import type { WorkflowServices } from "@bernouy/workflows";
import type { ProviderStores } from "../../../stores/providerStores";
import type { createNativeSourceGateway } from "../../../gateway/native/sources";
import type { SourceMachineCallerOptions } from "../../../gateway/native/sources/caller/interfaces";
import { createSourceMachineCaller } from "../../../gateway/native/sources/caller/machine";
import type { SourceReference } from "@bernouy/ulvia-sources";
import { workflowStorage } from "../execution/storage";
import { workflowRuntime } from "../execution/runtime";
import { nativeWorkflowAuthority } from "./authority";
import { nativeWorkflowEvents } from "./events";
import { nativeWorkflowContracts } from "./contracts";
import { nativeWorkflowExecution } from "./execution";

export async function composeNativeWorkflows(options: {
    stores: ProviderStores;
    gateway: Awaited<ReturnType<typeof createNativeSourceGateway>>;
    machine: SourceMachineCallerOptions;
    code: readonly SourceReference[];
    authorityId: string;
    artifacts: WorkflowServices["artifacts"];
}) {
    const { stores, gateway } = options;
    const storage = await workflowStorage(stores, gateway.scope.siteId);
    const authority = nativeWorkflowAuthority(gateway, options.authorityId);
    const events = nativeWorkflowEvents(createSourceMachineCaller(options.machine));
    const contracts = nativeWorkflowContracts(
        gateway,
        events,
        options.authorityId,
        options.code,
        options.machine.receiver.endpoint,
    );
    const abort = new AbortController();
    const services: WorkflowServices = {
        ...storage,
        artifacts: options.artifacts,
        now: Date.now,
        authority,
        contracts,
        domainSubscriptions: events.subscriptions,
        execution: nativeWorkflowExecution(stores, gateway, { authority, contracts }, abort.signal),
    };
    return workflowRuntime(stores, gateway.scope.siteId, services, abort, storage.store);
}
