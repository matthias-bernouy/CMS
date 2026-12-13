import { EventsError, eventDefinitionDigest } from "@bernouy/cms-events";
import type { EventsAuthority } from "@bernouy/cms-events";
import { assertEventMessageReceiver } from "@bernouy/cms-gateway/events";
import { sourceTargetPin } from "@bernouy/cms-gateway/source";
import { SchemaResolutionError } from "@bernouy/ulvia-sources/language/resolution";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { createNativeSourceGateway } from "../../../gateway/native/sources";
import type { Db } from "mongodb";
import { originParent } from "../origins/parent";
import { nativeEventScope } from "./scope";

export function nativeEventsAuthority(
    gateway: Awaited<ReturnType<typeof createNativeSourceGateway>>,
    authorityId: string,
    db: Db,
): EventsAuthority {
    const access = nativeEventScope(gateway, authorityId);
    const metadata: EventsAuthority["metadata"] = async (owner) => {
        if (owner.siteId !== gateway.scope.siteId) {
            throw new EventsError("FORBIDDEN");
        }
        const selected = await access.route(owner.namespace, owner.installationId);
        const api = await gateway.routes.describe(gateway.scope, owner.namespace);
        if (
            !api ||
            canonicalizeIJson(api.selectionState) !== canonicalizeIJson(selected.selectionState) ||
            !(await gateway.routes.isCurrent(selected))
        ) {
            throw new EventsError("FORBIDDEN");
        }
        return { version: api.requested.version, capabilities: api.capabilities, events: api.events };
    };
    const assertSource: EventsAuthority["assertSource"] = async (definition) => {
        const api = await metadata(definition.owner);
        if (
            !api.events.some(
                ({ owner, definition: event }) =>
                    owner.sourceId === definition.owner.namespace &&
                    event.id === definition.eventType &&
                    eventDefinitionDigest(event) === definition.digest,
            )
        ) {
            throw new EventsError("DEFINITION_CONFLICT");
        }
    };
    return {
        metadata,
        assertSource,
        owner: access.owned,
        async reader(context, namespace) {
            const claims = access.context(context);
            if (claims.actor.kind === "administrator" && !claims.origin) {
                await access.administrator(context);
                return namespace
                    ? {
                          siteId: gateway.scope.siteId,
                          installationId: (await access.route(namespace)).installation.installation.id,
                          namespace,
                      }
                    : null;
            }
            const origin = access.origin(context);
            return access.owned(context, namespace ?? origin.source.sourceId);
        },
        async source(context, namespace) {
            const claims = access.context(context);
            if (claims.actor.kind === "administrator" && !claims.origin) {
                await access.administrator(context);
            } else {
                const origin = access.origin(context);
                await access.owned(context, origin.source.sourceId);
            }
            // Admitted schema discovery is distinct from publishing another Source's facts.
            return {
                siteId: gateway.scope.siteId,
                installationId: (await access.route(namespace)).installation.installation.id,
                namespace,
            };
        },
        async subscriber(context, consumerContractId) {
            if (access.context(context).actor.kind !== "source") {
                throw new EventsError("FORBIDDEN");
            }
            const owner = await access.owned(context, consumerContractId);
            return { siteId: owner.siteId, installationId: owner.installationId, consumerContractId };
        },
        async receiver(owner, configuration) {
            if (
                owner.siteId !== gateway.scope.siteId ||
                owner.consumerContractId !== configuration.delivery.contractId
            ) {
                throw new EventsError("FORBIDDEN");
            }
            const selected = await access.route(owner.consumerContractId, owner.installationId);
            const capability = selected.capabilities.find(
                ({ definition }) => definition.id === configuration.delivery.capabilityId,
            )?.definition;
            if (!capability) {
                throw new EventsError("INVALID_INPUT");
            }
            try {
                assertEventMessageReceiver(capability);
            } catch {
                throw new EventsError("INVALID_INPUT");
            }
            await gateway.invoker.assertCapabilityAuthority({
                ...gateway.scope,
                sourceId: owner.consumerContractId,
                capabilityId: capability.id,
                actor: { kind: "system", serviceId: "cms-events-delivery" },
                expectedTarget: sourceTargetPin(selected),
            });
            const installed = selected.installation.installation;
            return {
                installationId: installed.id,
                contractId: owner.consumerContractId,
                capabilityId: capability.id,
                version: selected.requested.version,
                digest: selected.requested.digest,
                endpoint: installed.endpoint,
                accountId: installed.accountId,
                instanceId: installed.runtimeInstanceId,
            };
        },
        async schema(definition, resolverId, input) {
            await assertSource(definition);
            const selected = await access.route(definition.owner.namespace, definition.owner.installationId);
            if (
                !selected.capabilities.some(
                    ({ definition: capability }) => capability.id === resolverId && capability.schemaResolver,
                )
            ) {
                throw new EventsError("INVALID_INPUT");
            }
            const result = await gateway.invoker.invoke({
                ...gateway.scope,
                sourceId: definition.owner.namespace,
                capabilityId: resolverId,
                input,
                actor: { kind: "system", serviceId: "cms-events-schema" },
                expectedTarget: sourceTargetPin(selected),
            });
            if (result.kind === "declared-error" && result.errorCode === "SCHEMA_VERSION_CONFLICT") {
                throw new SchemaResolutionError("SCHEMA_VERSION_CONFLICT");
            }
            if (result.kind === "declared-error" && result.errorCode === "NOT_FOUND") {
                throw new EventsError("NOT_FOUND");
            }
            if (result.kind !== "success") {
                throw new EventsError("CORE_UNAVAILABLE");
            }
            return result.output;
        },
        async ancestry(context, causeDeliveryId) {
            const claims = access.context(context);
            if (causeDeliveryId) {
                if (claims.actor.kind !== "source") {
                    throw new EventsError("FORBIDDEN");
                }
                await access.owned(context, claims.actor.source.sourceId);
                return (
                    await originParent(
                        db,
                        gateway.scope.siteId,
                        claims.actor.installationId,
                        causeDeliveryId,
                        claims.actor.source.sourceId,
                    )
                ).causation;
            }
            return claims.eventCausation ?? [];
        },
    };
}
