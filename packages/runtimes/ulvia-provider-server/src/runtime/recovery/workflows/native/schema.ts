import { WorkflowError } from "@bernouy/workflows";
import { resolveSchema, SchemaResolutionError } from "@bernouy/ulvia-sources/language/resolution";
import type { UlviaSchema } from "@bernouy/ulvia-sources/language/schema";
import { sourceTargetPin } from "@bernouy/cms-gateway/source";
import type { createNativeSourceGateway } from "../../../gateway/native/sources";

/** The authenticated resolver owns its durable seal; discovery does not grant execution. */
export function nativeWorkflowSchema(
    gateway: Pick<Awaited<ReturnType<typeof createNativeSourceGateway>>, "scope" | "routes" | "invoker">,
) {
    return async (sourceId: string, schema: UlviaSchema, value: unknown, input: unknown, allowLatest = false) => {
        const route = await gateway.routes.resolve(gateway.scope, sourceId);
        if (!route) {
            throw new WorkflowError("INVALID_DEFINITION", "capabilities.unavailable");
        }
        const resolved = await resolveSchema(schema, value, {
            input,
            allowLatest,
            capabilities: route.capabilities.map(({ definition }) => definition),
            seal: async () => undefined,
            invoke: async (resolver, selector) => {
                const owner = route.capabilities.find(({ definition }) => definition.id === resolver.id)?.owner;
                if (!owner) {
                    throw new WorkflowError("INVALID_DEFINITION");
                }
                const result = await gateway.invoker.invoke({
                    ...gateway.scope,
                    sourceId: owner.sourceId,
                    capabilityId: resolver.id,
                    input: selector,
                    actor: { kind: "system", serviceId: "cms-workflows-schema" },
                    expectedTarget: sourceTargetPin(route, owner),
                });
                if (result.kind === "declared-error" && result.errorCode === "SCHEMA_VERSION_CONFLICT") {
                    throw new SchemaResolutionError("SCHEMA_VERSION_CONFLICT");
                }
                if (result.kind !== "success") {
                    throw new SchemaResolutionError("SCHEMA_RESOLVER_UNAVAILABLE");
                }
                return result.output;
            },
        });
        if (!(await gateway.routes.isCurrent(route))) {
            throw new WorkflowError("CORE_UNAVAILABLE");
        }
        return resolved;
    };
}
