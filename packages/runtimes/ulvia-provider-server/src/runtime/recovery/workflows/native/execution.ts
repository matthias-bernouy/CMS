import { readWorkflowSourceOperation } from "../execution/operations";
import { resolveWorkflowCall, WorkflowError } from "@bernouy/workflows";
import type { WorkflowServices } from "@bernouy/workflows";
import { projectSchemaValue } from "@bernouy/ulvia-sources/language/schema";
import { sourceTargetPin } from "@bernouy/cms-gateway/source";
import { MongoProviderOperationStore } from "../../../provider-operations/MongoProviderOperationStore";
import type { ProviderStores } from "../../../stores/providerStores";
import type { createNativeSourceGateway } from "../../../gateway/native/sources";

/** Execute the reviewed durable plan under its current administrator, never under a fabricated Source actor. */
export function nativeWorkflowExecution(
    stores: ProviderStores,
    gateway: Awaited<ReturnType<typeof createNativeSourceGateway>>,
    services: Pick<WorkflowServices, "authority" | "contracts">,
    signal: AbortSignal,
): WorkflowServices["execution"] {
    const operations = new MongoProviderOperationStore(stores.db);
    return {
        async invoke(resolved, input, administratorId, idempotencyKey, causation) {
            await services.authority.assertAdministrator(administratorId);
            const current = await resolveWorkflowCall(
                resolved,
                services.contracts,
                `capabilities.${resolved.capability.id}`,
            );
            const target = await gateway.routes.resolve(gateway.scope, current.target.contractId);
            if (
                !target ||
                target.selection.installationId !== current.target.installationId ||
                target.requested.version !== current.target.version ||
                target.requested.digest !== current.target.digest ||
                target.installation.installation.runtimeInstanceId !== current.target.instanceId ||
                target.installation.installation.accountId !== current.target.accountId ||
                target.installation.installation.endpoint !== current.target.endpoint
            ) {
                throw new WorkflowError("CAPABILITY_CHANGED");
            }
            const result = await gateway.invoker.invoke({
                ...gateway.scope,
                sourceId: current.target.contractId,
                capabilityId: current.target.capabilityId,
                expectedTarget: sourceTargetPin(target),
                input,
                signal,
                actor: { kind: "administrator", subjectId: administratorId },
                ...(idempotencyKey ? { idempotencyKey } : {}),
                ...(causation ? { eventCausation: causation } : {}),
            });
            return result.kind === "success" && resolved.capability.behavior.execution === "sync"
                ? { ...result, output: projectSchemaValue(resolved.capability.output, result.output) }
                : result;
        },
        operation: (resolved, operationId) =>
            readWorkflowSourceOperation(operations, gateway.scope, resolved, operationId),
    };
}
