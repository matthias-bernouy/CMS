import type { SourceAuthorizedInvocation, SourceGatewayOptions } from "../interfaces/ports";
import type { SourceGatewayInvocation, SourceGatewayDispatch } from "../interfaces/invocation";
import type { GatewayResult, GatewayTransportResponse } from "cms-gateway/invocation/interfaces/Invocation";
import type { SourceGatewayAuthorization } from "../authorization";
import { sourceWireActor } from "./identity";
import { sourceCommandAudit } from "./audit";
import { sourceGatewayResponse } from "../validation/schemas";
import { SourceGatewayError } from "../../errors";
import { SchemaResolutionError } from "@bernouy/ulvia-sources/language/resolution";
import { sourceDelegationDispatch } from "../delegation/dispatch";

export async function dispatchSourceInvocation(
    context: SourceAuthorizedInvocation,
    input: Readonly<Record<string, unknown>>,
    requestId: string,
    options: SourceGatewayOptions,
    authorization: SourceGatewayAuthorization,
    invoke: (value: SourceGatewayInvocation) => Promise<GatewayResult>,
    deadline: number,
): Promise<GatewayResult> {
    const command = context.capability.behavior.effect === "command";
    if (command && !options.commandAudit) {
        throw new SourceGatewayError("transport_failure", "A durable Source command audit is required", { requestId });
    }
    const actor = await sourceWireActor(context, options);
    context.invocation.signal?.throwIfAborted();
    const delegation = await sourceDelegationDispatch(context, input, requestId, options, deadline);
    let auditStarted = false;
    let dispatched = false;
    let fenced = false;
    let settled = false;
    let response: GatewayTransportResponse | undefined;
    let result: GatewayResult | undefined;
    const settle = () => {
        if (command && dispatched && !settled) {
            settled = true;
            options.commandSettled?.(context.invocation.sourceId, context.capability.id);
        }
    };
    const { expectedTarget: _, delegationTicket: _ticket, signal, ...fields } = context.invocation;
    const request: SourceGatewayDispatch = Object.freeze({
        ...fields,
        requestId,
        route: context.route,
        input,
        actor,
        ...delegation.fields,
        ...(!command && signal ? { signal } : {}),
        authorizeDispatch: async () => {
            fenced = false;
            if (dispatched) {
                throw new SourceGatewayError("not_authorized", "Source dispatch authority was already consumed");
            }
            await authorization.assertCurrent(context);
            await delegation.beforeDispatch();
            fenced = true;
        },
        onDispatch: () => {
            if (!fenced || dispatched) {
                throw new SourceGatewayError(
                    "not_authorized",
                    "Source transport has no current single-use dispatch authority",
                );
            }
            fenced = false;
            dispatched = true;
        },
    });
    try {
        if (command) {
            await sourceCommandAudit(options, context, requestId, "started");
            auditStarted = true;
        }
        response = await options.transport.sendForGateway(request);
        if (!dispatched) {
            throw new SourceGatewayError(
                "invalid_source_response",
                "Source transport returned without consuming its dispatch authority",
            );
        }
        settle();
        result = await sourceGatewayResponse(context, response, input, requestId, options, invoke, async () => {
            await authorization.assertOutcomeCurrent(context);
            await delegation.assertCurrent();
        });
        await authorization.assertOutcomeCurrent(context);
        await delegation.assertCurrent();
        if (command) {
            await sourceCommandAudit(
                options,
                context,
                requestId,
                result.kind === "declared-error" ? "declared-error" : "completed",
                result.status,
                result.kind === "declared-error" ? result.errorCode : undefined,
            );
        }
        return delegation.hold(result);
    } catch (cause) {
        const stream = result?.kind === "binary" ? result.stream : response?.stream;
        if (stream instanceof ReadableStream && !stream.locked) {
            void stream.cancel(cause).catch(() => undefined);
        }
        try {
            settle();
        } catch {
            /* The dispatched command still needs its durable unknown-outcome marker. */
        }
        if (command && dispatched) {
            await sourceCommandAudit(options, context, requestId, "outcome-unknown").catch(() => undefined);
            throw new SourceGatewayError(
                "outcome_unknown",
                "Source command may have completed; reconcile its request ID before retrying",
                { cause, requestId },
            );
        }
        if (command && auditStarted) {
            await sourceCommandAudit(options, context, requestId, "rejected");
        }
        if (
            cause instanceof SourceGatewayError ||
            cause instanceof SchemaResolutionError ||
            context.invocation.signal?.aborted
        ) {
            throw cause;
        }
        throw new SourceGatewayError(
            "transport_failure",
            "Source transport failed before a domain outcome was validated",
            { cause, requestId },
        );
    } finally {
        await delegation.close();
    }
}
