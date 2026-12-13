import { WorkflowError } from "@bernouy/workflows";
import type { WorkflowCapability, WorkflowExecution } from "@bernouy/workflows";
import type { ProviderOperationStore } from "@bernouy/ulvia-provider";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import { assertSourceScope } from "@bernouy/ulvia-sources/runtime";
import type { SubscriptionTarget } from "@bernouy/cms-gateway/events";
import { canonicalizeIJson, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";

/** Private local queue only. A predecessor operation never acquires native Source provenance by being polled. */
export async function readWorkflowSourceOperation(
    store: Pick<ProviderOperationStore, "get">,
    scope: SourceScope,
    resolved: WorkflowCapability,
    operationId: string,
): ReturnType<WorkflowExecution["operation"]> {
    assertSourceScope(scope, scope);
    const { instanceId, siteId } = scope;
    if (
        !resolved.operationReadable ||
        typeof operationId !== "string" ||
        !operationId.length ||
        operationId.length > 128
    ) {
        throw new WorkflowError("PLAN_UNAVAILABLE");
    }
    const target = parseStrictJson(canonicalizeIJson(resolved.target, 4), 8192, 4) as SubscriptionTarget;
    const record = await store.get(siteId, operationId);
    const native = record?.context.sourceInvocation;
    if (
        !record ||
        !native ||
        native.protocol !== "ulvia-source-invocation/v1" ||
        record.siteId !== siteId ||
        record.context.siteId !== siteId ||
        record.context.invocation?.instanceId !== instanceId ||
        record.context.invocation.contractId !== native.requested.sourceId ||
        record.context.contractVersion !== native.requested.version ||
        native.instanceId !== instanceId ||
        native.siteId !== siteId ||
        native.installationId !== target.installationId ||
        native.requested.sourceId !== target.contractId ||
        native.requested.version !== target.version ||
        native.requested.digest !== target.digest ||
        native.capabilityId !== target.capabilityId ||
        native.accountId !== target.accountId ||
        native.runtimeInstanceId !== target.instanceId ||
        record.contractId !== native.requested.sourceId ||
        record.capabilityId !== native.capabilityId
    ) {
        throw new WorkflowError("PLAN_UNAVAILABLE");
    }
    return record.status === "succeeded"
        ? { state: "succeeded", output: record.result }
        : record.status === "failed"
          ? { state: "failed", errorCode: record.errorCode, errorOutput: record.errorOutput }
          : { state: "waiting" };
}
