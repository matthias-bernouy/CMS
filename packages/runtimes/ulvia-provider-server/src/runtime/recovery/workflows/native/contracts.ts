import { WorkflowEventMetadataCache } from "./cache";
import { nativeWorkflowSchema } from "./schema";
import { eventDefinitionDigest, eventHash } from "@bernouy/cms-events";
import type { EventDefinition } from "@bernouy/cms-events";
import type { WorkflowContracts } from "@bernouy/workflows";
import { WorkflowError } from "@bernouy/workflows";
import { SchemaResolutionError } from "@bernouy/ulvia-sources/language/resolution";
import { canonicalizeIJson, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import { sourceCapabilityGranted } from "@bernouy/ulvia-sources/runtime";
import type { SourceReference } from "@bernouy/ulvia-sources";
import { sourceTargetPin } from "@bernouy/cms-gateway/source";
import type { createNativeSourceGateway } from "../../../gateway/native/sources";
import type { nativeWorkflowEvents } from "./events";
import { officialSourceIdentity } from "../../../instances/system/execution/sources/identity";

/** Selected native metadata and native resolver invocation; no API catalogue or aggregate report. */
export function nativeWorkflowContracts(
    gateway: Pick<Awaited<ReturnType<typeof createNativeSourceGateway>>, "scope" | "routes" | "invoker">,
    events: Pick<ReturnType<typeof nativeWorkflowEvents>, "resolve">,
    authorityId: string,
    code: readonly SourceReference[],
    endpoint: string,
): WorkflowContracts {
    const routeFor = async (sourceId: string) => {
        const route = await gateway.routes.resolve(gateway.scope, sourceId);
        if (!route) {
            throw new WorkflowError("INVALID_DEFINITION", "capabilities.unavailable");
        }
        return route;
    };
    const resolve = nativeWorkflowSchema(gateway);
    const eventMetadata = new WorkflowEventMetadataCache();
    const contracts: WorkflowContracts = {
        resolveSchema: resolve,
        async resolveEvent(sourceId, eventType): Promise<EventDefinition> {
            const route = await routeFor(sourceId);
            const metadata = await gateway.routes.describe(gateway.scope, sourceId);
            if (
                !metadata ||
                canonicalizeIJson(metadata.selectionState) !== canonicalizeIJson(route.selectionState) ||
                !(await gateway.routes.isCurrent(route))
            ) {
                throw new WorkflowError("CORE_UNAVAILABLE");
            }
            const selected = metadata.events.find(({ definition }) => definition.id === eventType);
            const key = canonicalizeIJson({
                requested: route.requested,
                source: route.source.digest,
                installationId: route.selection.installationId,
                authorityDigest: route.installation.authorityDigest,
                eventType,
            });
            const definition = await eventMetadata.get(
                canonicalizeIJson({ ...gateway.scope, head: route.selectionState }),
                key,
                async () => {
                    const dto = await events.resolve(sourceId, eventType);
                    if (!(await gateway.routes.isCurrent(route))) {
                        throw new WorkflowError("CORE_UNAVAILABLE");
                    }
                    if (
                        !selected ||
                        selected.owner.sourceId !== sourceId ||
                        dto.contractId !== sourceId ||
                        dto.installationId !== route.selection.installationId ||
                        dto.eventType !== eventType ||
                        dto.version !== route.requested.version ||
                        dto.digest !== eventDefinitionDigest(selected.definition) ||
                        dto.definitionId !==
                            eventHash({
                                owner: {
                                    siteId: gateway.scope.siteId,
                                    installationId: route.selection.installationId,
                                    namespace: sourceId,
                                },
                                eventType,
                                eventDigest: dto.digest,
                            }) ||
                        dto.retired ||
                        canonicalizeIJson(parseStrictJson(dto.schemaJson, 1048576, 64)) !==
                            canonicalizeIJson(selected.definition.schema)
                    ) {
                        throw new WorkflowError("INVALID_DEFINITION", "trigger.eventUnavailable");
                    }
                    const { owner, definition } = selected;
                    return {
                        id: dto.definitionId,
                        owner: {
                            siteId: gateway.scope.siteId,
                            installationId: dto.installationId,
                            namespace: sourceId,
                        },
                        eventType,
                        version: dto.version,
                        digest: dto.digest,
                        // Immutable private event format retains this label; coordinates are native Source pins.
                        declaringContract: { contractId: owner.sourceId, version: owner.version, digest: owner.digest },
                        schema: definition.schema,
                        sensitive: definition.sensitive,
                        ...(definition.filterKeys ? { filterKeys: definition.filterKeys } : {}),
                        retired: false,
                        createdAt: dto.createdAt,
                    };
                },
            );
            if (!(await gateway.routes.isCurrent(route))) {
                throw new WorkflowError("CORE_UNAVAILABLE");
            }
            return definition;
        },
        async resolveEventSchema(definition, value, allowLatest = false) {
            const current = await contracts.resolveEvent!(definition.owner.namespace, definition.eventType);
            if (
                current.id !== definition.id ||
                current.digest !== definition.digest ||
                canonicalizeIJson(current.owner) !== canonicalizeIJson(definition.owner)
            ) {
                throw new WorkflowError("SOURCE_CHANGED");
            }
            try {
                return await resolve(definition.owner.namespace, definition.schema, value, undefined, allowLatest);
            } catch (error) {
                if (error instanceof SchemaResolutionError && error.code === "SCHEMA_VERSION_CONFLICT") {
                    throw new WorkflowError("RESOURCE_SCHEMA_CHANGED", "trigger.resource.version");
                }
                throw error;
            }
        },
        async resolve(sourceId, capabilityId) {
            const route = await routeFor(sourceId);
            const entry = route.capabilities.find(({ definition }) => definition.id === capabilityId);
            if (
                !entry ||
                !sourceCapabilityGranted(route.grants, {
                    source: sourceTargetPin(route).source,
                    requested: route.requested,
                    owner: entry.owner,
                    installationId: route.selection.installationId,
                    capabilityId,
                    ...entry.definition.behavior,
                    access: entry.definition.access,
                })
            ) {
                throw new WorkflowError("INVALID_DEFINITION", `capabilities.${capabilityId}`);
            }
            const installed = route.installation.installation;
            return {
                capability: entry.definition,
                operationReadable:
                    installed.authorityId === authorityId &&
                    installed.endpoint === endpoint &&
                    installed.accountId === gateway.scope.instanceId &&
                    installed.runtimeInstanceId ===
                        officialSourceIdentity({
                            ...gateway.scope,
                            sourceId: installed.approval.source.sourceId,
                            installationId: installed.id,
                        }).runtimeInstanceId &&
                    code.some((pin) => canonicalizeIJson(pin) === canonicalizeIJson(installed.approval.source)),
                target: {
                    installationId: installed.id,
                    contractId: sourceId,
                    capabilityId,
                    version: route.requested.version,
                    digest: route.requested.digest,
                    endpoint: installed.endpoint,
                    accountId: installed.accountId,
                    instanceId: installed.runtimeInstanceId,
                },
            };
        },
    };
    return contracts;
}
