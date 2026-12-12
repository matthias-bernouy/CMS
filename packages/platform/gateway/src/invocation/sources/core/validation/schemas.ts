import {
    containsResolvedSchema,
    resolveSchema,
    SchemaResolutionError,
    parseSchemaDescriptor,
} from "@bernouy/ulvia-sources/language/resolution";
import type { UlviaSchema } from "@bernouy/ulvia-sources/language/schema";
import type { SourceAuthorizedInvocation, SourceGatewayOptions } from "../interfaces/ports";
import type { SourceGatewayInvocation } from "../interfaces/invocation";
import type { GatewayResult, GatewayTransportResponse } from "cms-gateway/invocation/interfaces/Invocation";
import { validateResponse } from "cms-gateway/invocation/core/validation/response";
import { sourceTarget } from "../authorization";
import { SourceGatewayError } from "../../errors";
import { captureSourceOutcome } from "./envelope";

export async function resolveSourceSchema(
    schema: UlviaSchema,
    value: unknown,
    input: unknown,
    context: SourceAuthorizedInvocation,
    invoke: (value: SourceGatewayInvocation) => Promise<GatewayResult>,
): Promise<UlviaSchema> {
    if (!containsResolvedSchema(schema)) {
        return schema;
    }
    return (
        await resolveSchema(schema, value, {
            capabilities: context.route.capabilities.map(({ definition }) => definition),
            input,
            seal: async () => undefined,
            invoke: async (resolver, selector) => {
                const resolved = context.route.capabilities.find(({ definition }) => definition.id === resolver.id);
                if (!resolved?.definition.schemaResolver) {
                    throw new SourceGatewayError(
                        "invalid_route",
                        "Source schema resolver is not declared in this exact API",
                    );
                }
                const result = await invoke({
                    ...context.invocation,
                    sourceId: resolved.owner.sourceId,
                    capabilityId: resolver.id,
                    expectedTarget: sourceTarget(context.route, resolved.owner),
                    input: selector,
                    bindingId: undefined,
                    bindingTransport: undefined,
                    binaryBody: undefined,
                    metadataOnly: undefined,
                    idempotencyKey: undefined,
                    actorCredential: undefined,
                });
                if (result.kind === "declared-error" && result.errorCode === "SCHEMA_VERSION_CONFLICT") {
                    throw new SchemaResolutionError("SCHEMA_VERSION_CONFLICT");
                }
                if (result.kind !== "success") {
                    throw new SourceGatewayError(
                        "invalid_source_response",
                        "Source resolver did not return a schema descriptor",
                    );
                }
                return result.output;
            },
        })
    ).schema;
}

export async function sourceGatewayResponse(
    context: SourceAuthorizedInvocation,
    response: GatewayTransportResponse,
    input: Readonly<Record<string, unknown>>,
    requestId: string,
    options: SourceGatewayOptions,
    invoke: (value: SourceGatewayInvocation) => Promise<GatewayResult>,
    assertCurrent: () => Promise<void>,
) {
    try {
        response = captureSourceOutcome(response);
        const output =
            !response.errorCode && context.capability.behavior.execution === "sync"
                ? await resolveSourceSchema(context.capability.output, response.output, input, context, invoke)
                : context.capability.output;
        const result = validateResponse(
            { ...context.capability, output },
            response,
            requestId,
            context.invocation.metadataOnly,
        );
        if (result.kind === "success" && context.capability.schemaResolver) {
            const descriptor = parseSchemaDescriptor(result.output);
            if ((input.version !== undefined && input.version !== descriptor.version) || !options.schemaVersions) {
                throw new SourceGatewayError(
                    "invalid_source_response",
                    "Source schema descriptor needs its exact requested version and host seal authority",
                );
            }
            await assertCurrent();
            await options.schemaVersions.seal({
                instanceId: context.route.instanceId,
                siteId: context.route.siteId,
                actor: context.invocation.actor,
                target: { ...sourceTarget(context.route), capabilityId: context.capability.id, owner: context.owner },
                descriptor,
            });
        }
        return result;
    } catch (cause) {
        if (response?.stream instanceof ReadableStream && !response.stream.locked) {
            void response.stream.cancel(cause).catch(() => undefined);
        }
        if (cause instanceof SourceGatewayError || cause instanceof SchemaResolutionError) {
            throw cause;
        }
        throw new SourceGatewayError("invalid_source_response", "Source domain outcome violates its exact capability", {
            cause,
        });
    }
}
