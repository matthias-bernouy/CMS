import { workflowStorage } from "./execution/storage";
import { workflowRuntime } from "./execution/runtime";
import { workflowSchemaResolver } from "./schema";
import { SchemaResolutionError } from "@bernouy/ulvia-sources/language/resolution";
import { resolveWorkflowCall } from "@bernouy/workflows";
import { projectSchemaValue } from "@bernouy/ulvia-sources/language/schema";
import { EventDefinitions, EventSubscriptions, EventsError, resolveEventSchema } from "@bernouy/cms-events";
import type { EventServices } from "@bernouy/cms-events";
import { capabilityGranted } from "@bernouy/ulvia-sources/execution/selections";
import { WorkflowError } from "@bernouy/workflows";
import type { WorkflowServices } from "@bernouy/workflows";
import type { createProviderGateway } from "../../gateway/createProviderGateway";
import type { ProviderStores } from "../../stores/providerStores";
import { MongoProviderOperationStore } from "../../provider-operations/MongoProviderOperationStore";
import { workflowAuthority } from "./authority";
export async function composeWorkflows(options: {
    events: EventServices;
    artifacts: WorkflowServices["artifacts"];
    instanceId: string;
    providerId: string;
    stores: ProviderStores;
    gateway: Awaited<ReturnType<typeof createProviderGateway>>;
}) {
    const { stores, gateway, instanceId, providerId } = options;
    const { values, store, installationStore } = await workflowStorage(stores, gateway.siteId);
    const operations = new MongoProviderOperationStore(stores.db);
    const owner = async () => {
        const route = await gateway.routes.resolve(gateway.siteId, "ulvia/cms.workflows");
        if (
            !route ||
            route.installation.installation.providerId !== providerId ||
            route.installation.installation.accountId !== instanceId ||
            !(await gateway.routes.isCurrent(route))
        ) {
            throw new WorkflowError("FORBIDDEN");
        }
        return {
            siteId: gateway.siteId,
            installationId: route.selection.installationId,
            consumerContractId: "ulvia/cms.workflows",
        };
    };
    const abort = new AbortController();
    const authority = workflowAuthority(gateway, instanceId, providerId);
    const services: WorkflowServices = {
        store,
        values,
        installationStore,
        artifacts: options.artifacts,
        authority,
        now: Date.now,
        domainSubscriptions: {
            ensure: async (id, configuration, revision) => {
                try {
                    return await new EventSubscriptions(options.events).ensure(
                        await owner(),
                        id,
                        revision,
                        configuration,
                    );
                } catch (error) {
                    throw error instanceof EventsError
                        ? new WorkflowError(
                              error.code === "SUBSCRIPTION_CONFLICT" ? "TRIGGER_CONFLICT" : "PLAN_UNAVAILABLE",
                          )
                        : error;
                }
            },
            disable: async (id) => {
                const scoped = await owner();
                const current = await options.events.store.subscription(scoped, id);
                if (!current || current.deleted || !current.enabled) {
                    return { revision: current?.revision ?? 0 };
                }
                return new EventSubscriptions(options.events).update(scoped, id, current.revision, {
                    definitionId: current.definitionId,
                    definitionDigest: current.definitionDigest,
                    ...(current.filterJson === undefined ? {} : { filterJson: current.filterJson }),
                    enabled: false,
                    delivery: current.delivery,
                });
            },
            remove: async (id) => {
                await new EventSubscriptions(options.events).cancel(await owner(), id);
            },
        },
        contracts: {
            async resolveEvent(contractId, eventType) {
                const source = await gateway.routes.resolve(gateway.siteId, contractId);
                if (!source) {
                    const selected = await gateway.selections.get(gateway.siteId);
                    const installed =
                        selected?.plan.selections.some((pin) => pin.contractId === contractId) ||
                        selected?.plan.authority.capabilities.some((entry) => entry.contractId === contractId);
                    throw new WorkflowError(
                        installed ? "CORE_UNAVAILABLE" : "INVALID_DEFINITION",
                        "trigger.eventUnavailable",
                    );
                }
                if (!(await gateway.routes.isCurrent(source))) {
                    throw new WorkflowError("CORE_UNAVAILABLE");
                }
                try {
                    return await new EventDefinitions(options.events).resolve(
                        {
                            siteId: gateway.siteId,
                            installationId: source.selection.installationId,
                            namespace: contractId,
                        },
                        eventType,
                    );
                } catch (error) {
                    if (
                        error instanceof EventsError &&
                        ["NOT_FOUND", "DEFINITION_CONFLICT", "DEFINITION_RETIRED"].includes(error.code)
                    ) {
                        throw new WorkflowError("INVALID_DEFINITION", "trigger.eventUnavailable");
                    }
                    throw new WorkflowError("CORE_UNAVAILABLE");
                }
            },
            async resolveEventSchema(definition, value, allowLatest) {
                try {
                    return await resolveEventSchema(options.events, definition, value, allowLatest);
                } catch (error) {
                    if (error instanceof SchemaResolutionError && error.code === "INVALID_SELECTOR") {
                        throw error;
                    }
                    if (error instanceof SchemaResolutionError && error.code === "SCHEMA_VERSION_CONFLICT") {
                        throw new WorkflowError("RESOURCE_SCHEMA_CHANGED", "trigger.resource.version");
                    }
                    if (
                        error instanceof EventsError &&
                        ["NOT_FOUND", "INVALID_INPUT", "DEFINITION_CONFLICT"].includes(error.code)
                    ) {
                        throw new WorkflowError("INVALID_DEFINITION", "trigger.resourceUnavailable");
                    }
                    throw new WorkflowError("CORE_UNAVAILABLE");
                }
            },
            resolveSchema: workflowSchemaResolver(gateway, stores),
            async resolve(contractId, capabilityId) {
                const route = await gateway.routes.resolve(gateway.siteId, contractId);
                const capability = route?.requestedRelease.admission.release.capabilities.find(
                    ({ id }) => id === capabilityId,
                );
                const selected = await gateway.selections.get(gateway.siteId);
                const installation = route?.installation.installation;
                const targetInstance = route?.installation.observation?.report.instanceId;
                if (!route) {
                    const installed = selected?.plan.authority.capabilities.some(
                        (entry) => entry.contractId === contractId && entry.capabilityId === capabilityId,
                    );
                    throw new WorkflowError(
                        installed ? "CORE_UNAVAILABLE" : "INVALID_DEFINITION",
                        "capabilities.unavailable",
                    );
                }
                if (
                    !capability ||
                    !selected ||
                    !capabilityGranted(selected.grants, route.selection.contractId, capabilityId)
                ) {
                    throw new WorkflowError("INVALID_DEFINITION", `capabilities.${capabilityId}`);
                }
                if (!installation || !targetInstance || !(await gateway.routes.isCurrent(route))) {
                    throw new WorkflowError("CORE_UNAVAILABLE");
                }
                return {
                    capability,
                    operationReadable:
                        installation.providerId === providerId &&
                        installation.accountId === instanceId &&
                        targetInstance === instanceId,
                    target: {
                        installationId: installation.id,
                        contractId,
                        capabilityId,
                        version: route.requestedRelease.admission.release.version,
                        digest: route.requestedRelease.admission.digest,
                        endpoint: installation.endpoint,
                        accountId: installation.accountId,
                        instanceId: targetInstance,
                    },
                };
            },
        },
        execution: {
            async invoke(resolved, input, administratorId, idempotencyKey, causation) {
                await authority.assertAdministrator(administratorId);
                const current = await resolveWorkflowCall(
                    resolved,
                    services.contracts,
                    `capabilities.${resolved.capability.id}`,
                );
                const result = await gateway.invoker.invoke({
                    siteId: gateway.siteId,
                    contractId: current.target.contractId,
                    capabilityId: current.target.capabilityId,
                    expectedTarget: {
                        installationId: current.target.installationId,
                        endpoint: current.target.endpoint,
                        accountId: current.target.accountId,
                        instanceId: current.target.instanceId,
                        version: current.target.version,
                        digest: current.target.digest,
                    },
                    input,
                    signal: abort.signal,
                    ...(causation ? { eventCausation: causation } : {}),
                    actor: { kind: "administrator", subjectId: administratorId },
                    ...(idempotencyKey ? { idempotencyKey } : {}),
                });
                return result.kind === "success" && resolved.capability.behavior.execution === "sync"
                    ? { ...result, output: projectSchemaValue(resolved.capability.output, result.output) }
                    : result;
            },
            async operation(resolved, operationId) {
                const record = resolved.operationReadable ? await operations.get(gateway.siteId, operationId) : null;
                if (
                    !record ||
                    record.context.invocation?.instanceId !== instanceId ||
                    record.context.connectionId !== resolved.target.installationId ||
                    record.contractId !== resolved.target.contractId ||
                    record.context.contractVersion !== resolved.target.version ||
                    record.capabilityId !== resolved.target.capabilityId
                ) {
                    throw new WorkflowError("PLAN_UNAVAILABLE");
                }
                return record.status === "succeeded"
                    ? { state: "succeeded", output: record.result }
                    : record.status === "failed"
                      ? { state: "failed", errorCode: record.errorCode, errorOutput: record.errorOutput }
                      : { state: "waiting" };
            },
        },
    };
    return workflowRuntime(stores, gateway.siteId, services, abort, store);
}
