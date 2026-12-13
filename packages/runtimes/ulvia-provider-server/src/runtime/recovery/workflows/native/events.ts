import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { WorkflowError } from "@bernouy/workflows";
import type { WorkflowDomainSubscriptions } from "@bernouy/workflows";
import type { EventDefinition, EventSubscriptionConfiguration } from "@bernouy/cms-events";
import type { createSourceMachineCaller } from "../../../gateway/native/sources/caller/machine";

type DefinitionDto = Pick<
    EventDefinition,
    "eventType" | "version" | "digest" | "sensitive" | "retired" | "createdAt" | "filterKeys"
> & {
    definitionId: string;
    contractId: string;
    installationId: string;
    schemaJson: string;
};
type SubscriptionDto = { revision: number; configuration: EventSubscriptionConfiguration };

/** Workflows' declared machine dependencies are checked by the native Gateway for every call. */
export function nativeWorkflowEvents(caller: ReturnType<typeof createSourceMachineCaller>) {
    const request = async (capabilityId: string, input: unknown, missing = false) => {
        const result = await caller.invoke("ulvia/cms.events", capabilityId, input, { authority: "source" });
        if (result.kind === "declared-error") {
            if (missing && result.errorCode === "NOT_FOUND") {
                return null;
            }
            if (["CORE_UNAVAILABLE", "FORBIDDEN"].includes(result.errorCode)) {
                throw new WorkflowError("CORE_UNAVAILABLE");
            }
            if (capabilityId === "sources.resolve") {
                throw new WorkflowError("INVALID_DEFINITION", "trigger.eventUnavailable");
            }
            throw new WorkflowError(
                ["REVISION_CONFLICT", "SUBSCRIPTION_CONFLICT"].includes(result.errorCode)
                    ? "TRIGGER_CONFLICT"
                    : "PLAN_UNAVAILABLE",
            );
        }
        if (result.kind !== "success") {
            throw new WorkflowError("CORE_UNAVAILABLE");
        }
        return result.output;
    };
    const identity = (subscriptionId: string) => ({ consumerContractId: "ulvia/cms.workflows", subscriptionId });
    const read = async (id: string) =>
        (await request("subscriptions.get", identity(id), true)) as SubscriptionDto | null;
    const subscriptions: WorkflowDomainSubscriptions = {
        async ensure(id, configuration, expectedRevision) {
            const current = await read(id);
            if (!current) {
                if (expectedRevision !== 0) {
                    throw new WorkflowError("TRIGGER_CONFLICT");
                }
                return (await request("subscriptions.create", { ...identity(id), configuration })) as SubscriptionDto;
            }
            if (
                current.revision === expectedRevision + 1 &&
                canonicalizeIJson(current.configuration) === canonicalizeIJson(configuration)
            ) {
                return { revision: current.revision };
            }
            if (current.revision !== expectedRevision) {
                throw new WorkflowError("TRIGGER_CONFLICT");
            }
            return (await request("subscriptions.update", {
                ...identity(id),
                expectedRevision,
                configuration,
            })) as SubscriptionDto;
        },
        async disable(id) {
            const current = await read(id);
            if (!current || !current.configuration.enabled) {
                return { revision: current?.revision ?? 0 };
            }
            return (await request("subscriptions.update", {
                ...identity(id),
                expectedRevision: current.revision,
                configuration: { ...current.configuration, enabled: false },
            })) as SubscriptionDto;
        },
        async remove(id) {
            const current = await read(id);
            if (current) {
                await request("subscriptions.delete", { ...identity(id), expectedRevision: current.revision }, true);
            }
        },
    };
    return {
        subscriptions,
        async resolve(sourceId: string, eventType: string): Promise<DefinitionDto> {
            return (await request("sources.resolve", { contractId: sourceId, eventType })) as DefinitionDto;
        },
    };
}
