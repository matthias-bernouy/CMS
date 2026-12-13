import { assertSourceScope } from "@bernouy/ulvia-sources/runtime";
import { requestId as parseRequestId } from "cms-gateway/protocol/source/fields";
import type { SourceGatewayOptions } from "./interfaces/ports";
import type {
    SourceGatewayInvocation,
    SourceGatewayInvoker,
    SourceCapabilityAuthorityRequest,
} from "./interfaces/invocation";
import { captureSourceInvocation } from "./capture/invocation";
import { captureSourceCapabilityAuthority } from "./capture/authority";
import { sourceGatewayOptions } from "./capture/runtime";
import { SourceGatewayAuthorization } from "./authorization";
import { sourceInvocationInput } from "./input";
import { resolveSourceSchema } from "./validation/schemas";
import { dispatchSourceInvocation } from "./dispatch/invoke";
import { SourceGatewayError } from "../errors";
import { prepareSourceDelegation } from "./delegation/prepare";
import { SOURCE_DELEGATION_LIMITS } from "cms-gateway/access/sources/core/records";

/** Native capability execution: Source pins and approved authorities stay distinct throughout dispatch. */
export class SourceCapabilityGateway implements SourceGatewayInvoker {
    private readonly options: SourceGatewayOptions;
    private readonly authorization: SourceGatewayAuthorization;
    constructor(value: SourceGatewayOptions) {
        this.options = sourceGatewayOptions(value);
        this.authorization = new SourceGatewayAuthorization(this.options);
    }
    async assertAuthorized(value: Omit<SourceGatewayInvocation, "input">): Promise<void> {
        if (!value || Object.values(Object.getOwnPropertyDescriptors(value)).some((field) => !("value" in field))) {
            throw new SourceGatewayError("invalid_input", "Accessor invocation fields are forbidden");
        }
        const invocation = captureSourceInvocation({ ...value, input: {} });
        await prepareSourceDelegation(invocation, this.options, this.authorization);
    }
    /** Fresh target/actor grants for trusted receiver intent; delegation provenance needs its independent current root check. */
    async assertCapabilityAuthority(value: SourceCapabilityAuthorityRequest): Promise<void> {
        await this.authorization.prepare(captureSourceCapabilityAuthority(value), "receiver");
    }
    invoke(value: SourceGatewayInvocation) {
        return this.run(value, { calls: 0 }, 0);
    }
    private async run(value: SourceGatewayInvocation, budget: { calls: number }, depth: number) {
        if (++budget.calls > 128 || depth > 8) {
            throw new SourceGatewayError(
                "limit_exceeded",
                "Source schema invocation graph exceeds its call/depth bound",
            );
        }
        const captured = captureSourceInvocation(value);
        assertSourceScope(captured, this.options.scope);
        captured.signal?.throwIfAborted();
        const requestId = parseRequestId((this.options.requestId ?? (() => crypto.randomUUID()))());
        const started = Date.parse((this.options.now ?? (() => new Date().toISOString()))());
        if (!Number.isSafeInteger(started)) {
            throw new SourceGatewayError("invalid_input", "Invalid native Source invocation clock");
        }
        const invocation = Object.freeze({
            ...captured,
            trace: Object.freeze({
                traceId: captured.trace?.traceId ?? requestId,
                spanId: requestId,
                ...(captured.trace ? { parentSpanId: captured.trace.spanId } : {}),
            }),
        });
        try {
            const context = await prepareSourceDelegation(invocation, this.options, this.authorization);
            const nested = (value: SourceGatewayInvocation) =>
                this.run(
                    context.delegation
                        ? { ...value, actor: captured.actor, delegationTicket: captured.delegationTicket }
                        : value,
                    budget,
                    depth + 1,
                );
            let { input } = sourceInvocationInput(context.capability, context.invocation);
            const schema = await resolveSourceSchema(context.capability.input, input, input, context, nested);
            if (schema.type !== "object") {
                throw new SourceGatewayError(
                    "invalid_input",
                    "Source input resolver did not retain an object envelope",
                );
            }
            if (schema !== context.capability.input) {
                input = sourceInvocationInput(
                    { ...context.capability, input: schema },
                    { input, binaryBody: invocation.binaryBody },
                ).input;
            }
            return await dispatchSourceInvocation(
                context,
                input,
                requestId,
                this.options,
                this.authorization,
                nested,
                started + SOURCE_DELEGATION_LIMITS.rootDeadlineMs,
            );
        } catch (cause) {
            if (invocation.binaryBody && !invocation.binaryBody.stream.locked) {
                void invocation.binaryBody.stream.cancel(cause).catch(() => undefined);
            }
            throw cause;
        }
    }
}
