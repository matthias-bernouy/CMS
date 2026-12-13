import type { MongoWorkflowStore } from "@bernouy/workflows/mongo";
import { WorkflowRunner, WorkflowTriggers, WorkflowInstallations, WorkflowError } from "@bernouy/workflows";
import type { WorkflowServices } from "@bernouy/workflows";
import type { ProviderStores } from "../../../stores/providerStores";
import { fencedWorkflowStore } from "../fencedStore";

/** Shared durable lifecycle; the caller supplies either native or explicit predecessor authority ports. */
export function workflowRuntime(
    stores: ProviderStores,
    siteId: string,
    services: WorkflowServices,
    abort: AbortController,
    store: MongoWorkflowStore,
) {
    const { installationStore } = services;
    let stopped = false;
    Object.assign(services, { store: fencedWorkflowStore(store, services, stores.upgradeStorage, siteId) });
    const runner = new WorkflowRunner(services, { leaseMs: 30000, retryMs: 5000, maxAttempts: 12 });
    const triggers = new WorkflowTriggers(services);
    let triggerCursor: string | undefined;
    let healthCursor: string | undefined;
    return {
        services,
        async stop() {
            stopped = true;
            abort.abort();
        },
        async tick(limit: number) {
            if (stopped) {
                return 0;
            }
            await store.purgeRuns(Date.now(), limit);
            await store.purgeOrphans(Date.now(), limit);
            await store.recoverPublications(limit);
            for (const record of await installationStore.pending(limit)) {
                try {
                    const installations = new WorkflowInstallations(services);
                    if (record.pendingPublication !== null) {
                        await installations.finishPublication(record);
                    } else {
                        await installations.finishRemoval(record);
                    }
                } catch (error) {
                    stores.logger.warn("workflows.installation.recovery.failed", { installationId: record.id }, error);
                }
            }
            const pending = await store.pendingTriggers(limit, triggerCursor);
            triggerCursor = pending.length === limit ? pending.at(-1)!.id : undefined;
            for (const trigger of pending) {
                if (stopped) {
                    break;
                }
                try {
                    await triggers.settle(trigger);
                } catch (error) {
                    stores.logger.warn("workflows.trigger.recovery.failed", {
                        triggerId: trigger.id,
                        code: error instanceof WorkflowError ? error.code : "CORE_UNAVAILABLE",
                    });
                }
            }
            const healthPage = await store.triggers(healthCursor, Math.min(limit, 5));
            healthCursor = healthPage.nextCursor;
            for (const trigger of healthPage.items) {
                if (stopped) {
                    break;
                }
                if (trigger.state === "active") {
                    try {
                        await triggers.revalidate(trigger.id, trigger.revision);
                    } catch (error) {
                        stores.logger.warn("workflows.validation.deferred", { triggerId: trigger.id }, error);
                    }
                }
            }
            let count = 0;
            while (!stopped && count < limit && (await runner.runOne())) {
                count++;
            }
            return count;
        },
    };
}
