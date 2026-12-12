import { containsResolvedSchema } from "@bernouy/ulvia-sources/language/resolution";
import { projectRetainedOutput } from "./projection";
import type { UlviaSchema } from "@bernouy/ulvia-sources/language/schema";
import type { ProviderCapabilityInvocationContext, ProviderRoute } from "@bernouy/cms-gateway/provider/server";
import type { RuntimeCapabilityPlan } from "ulvia-sdk/compiler/plan";
import type { ProviderRegistrationOptions, StoredOperationAuthorization } from "ulvia-sdk/interfaces/runtime";
import { validateSchemaValue } from "@bernouy/ulvia-sources/language/schema";
import { presentedHandler } from "ulvia-sdk/provider/execution/presentation";
import type { CapturedHandler, RoutingClaims } from "ulvia-sdk/provider/execution/presentation";
import { selectedRoute } from "ulvia-sdk/provider/execution/routes";
import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import { hydrateProviderInvocationContext } from "@bernouy/cms-gateway/provider/server";

export function bindOperation<Dependencies>(
    entry: RuntimeCapabilityPlan<Dependencies>,
    handler: CapturedHandler,
    authorize: CapturedHandler | undefined,
    routes: readonly ProviderRoute[],
    options: ProviderRegistrationOptions,
    claimsFor: RoutingClaims,
    storedClaimsFor: RoutingClaims,
    authorizeStoredOperation?: StoredOperationAuthorization,
) {
    const guard = authorize ? presentedHandler(entry, authorize, routes, options, claimsFor) : undefined;
    const storedGuard = authorize
        ? presentedHandler(entry, authorize, routes, options, storedClaimsFor, true)
        : undefined;
    const execute = presentedHandler(entry, handler, routes, options, storedClaimsFor, true);
    return {
        invoke: async (input: Readonly<Record<string, unknown>>, context: ProviderCapabilityInvocationContext) => {
            const claims = claimsFor(context);
            const route = selectedRoute(routes, entry.contractId, entry.capability.id, context, claims);
            if (
                !context.invocation ||
                context.invocation.bindingId !== route.capability.binding.id ||
                context.invocation.contractId !== claims.contractId ||
                context.contractVersion !== claims.contractVersion
            ) {
                throw new TypeError("Durable operation requires matching receiver-selected binding evidence");
            }
            const release = entry.requests.find(
                (request) => request.contractId === claims.contractId && request.version === claims.contractVersion,
            );
            if (!release) {
                throw new TypeError("Operation does not match an exact implemented release");
            }
            if (
                entry.capability.behavior.effect === "command" &&
                entry.capability.behavior.idempotency === "keyed" &&
                !context.idempotencyKey
            ) {
                throw new TypeError("Keyed operation requires an idempotency key");
            }
            if (guard) {
                await guard(input, context);
            }
            return options.operations!.enqueue({
                providerId: options.providerId,
                siteId: context.siteId,
                instanceId: options.scope.instanceId,
                release,
                capabilityId: entry.capability.id,
                key: context.idempotencyKey,
                input: structuredClone(input),
                context,
            });
        },
        worker: async (input: Readonly<Record<string, unknown>>, context: ProviderCapabilityInvocationContext) => {
            if (authorizeStoredOperation) {
                const { http, signal, binaryBody, ...durable } = context;
                if (binaryBody || http?.transportRequest) {
                    throw new TypeError("Native recovered workers require persisted intent without a live transport");
                }
                context = Object.freeze(
                    hydrateProviderInvocationContext({
                        ...deepFreeze(
                            parseStrictJson(
                                canonicalizeIJson(durable),
                                512 * 1024,
                                64,
                            ) as ProviderCapabilityInvocationContext,
                        ),
                        ...(signal ? { signal } : {}),
                    }),
                );
                const row = parseStrictJson(canonicalizeIJson(input), 64 * 1024 * 1024, 64);
                if (!row || typeof row !== "object" || Array.isArray(row)) {
                    throw new TypeError("Native worker input requires a bounded JSON object");
                }
                input = deepFreeze(row as Record<string, unknown>);
            }
            await authorizeStoredOperation?.(input, context, entry.capability.id, "prepare");
            const claims = storedClaimsFor(context);
            if (
                !entry.requests.some(
                    (request) => request.contractId === claims.contractId && request.version === claims.contractVersion,
                )
            ) {
                throw new TypeError("Operation does not match an exact implemented release");
            }
            selectedRoute(routes, entry.contractId, entry.capability.id, context, claims, true);
            context.signal?.throwIfAborted();
            const resolve = async (schema: UlviaSchema, value: unknown) => {
                if (!containsResolvedSchema(schema)) {
                    return schema;
                }
                if (!options.resolveSchema) {
                    throw new TypeError("Dynamic workers require a host schema resolution authority");
                }
                return options.resolveSchema(entry.capability, schema, value, input, context);
            };
            validateSchemaValue(await resolve(entry.capability.input, input), input);
            if (storedGuard) {
                await storedGuard(input, context);
            }
            await authorizeStoredOperation?.(input, context, entry.capability.id, "execute");
            context.signal?.throwIfAborted();
            const output = await projectRetainedOutput(entry, await execute(input, context), resolve);
            context.signal?.throwIfAborted();
            validateSchemaValue(await resolve(entry.capability.output, output), output);
            return output;
        },
    };
}

/** The default durable worker bridge stores JSON DTOs; stream-backed operations need a complete host implementation. */
export function operationJsonSchema(schema: UlviaSchema): boolean {
    switch (schema.type) {
        case "binary":
            return false;
        case "object":
            return Object.values(schema.properties).every(operationJsonSchema);
        case "array":
            return operationJsonSchema(schema.items);
        case "map":
            return operationJsonSchema(schema.values);
        default:
            return true;
    }
}
