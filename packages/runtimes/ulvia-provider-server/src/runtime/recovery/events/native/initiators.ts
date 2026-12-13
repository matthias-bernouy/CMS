import { createHmac } from "node:crypto";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { EventsError } from "@bernouy/cms-events";
import type { EventInitiators, EventDefinition, EventServices } from "@bernouy/cms-events";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import type { createNativeSourceGateway } from "../../../gateway/native/sources";
import type { ProviderStores } from "../../../stores/providerStores";
import type { InitiatorActor } from "../origins/claims";
import { originCodec } from "../origins/claims";
import { originParent } from "../origins/parent";
import { nativeEventScope } from "./scope";

export function nativeEventInitiators(
    stores: ProviderStores,
    gateway: Awaited<ReturnType<typeof createNativeSourceGateway>>,
    authorityId: string,
    services: () => EventServices,
): EventInitiators {
    const { instanceId, siteId } = gateway.scope;
    const access = nativeEventScope(gateway, authorityId);
    const codec = originCodec(stores.fieldCrypto, instanceId, siteId);
    const identity = (actor: InitiatorActor) =>
        createHmac("sha256", stores.runtimeSessionSecret)
            .update("ulvia-event-initiator-identity/v1\0")
            .update(canonicalizeIJson(actor))
            .digest("hex");
    const seal = (definition: EventDefinition, occurrenceId: string, actor: InitiatorActor) => {
        if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(occurrenceId)) {
            throw new EventsError("INVALID_INPUT");
        }
        return codec.seal({
            format: "ulvia-event-initiator/v1",
            instanceId,
            owner: definition.owner,
            definitionId: definition.id,
            eventType: definition.eventType,
            occurrenceId,
            actor,
        });
    };
    const captureActor = async (
        context: ProviderCapabilityInvocationContext,
        definition: EventDefinition,
    ): Promise<InitiatorActor> => {
        const native = context.sourceInvocation;
        if (!native) {
            throw new EventsError("FORBIDDEN");
        }
        const claims = access.context(context, native.source.sourceId);
        const selected = await access.route(definition.owner.namespace, definition.owner.installationId);
        if (claims.source.sourceId === "ulvia/cms.events") {
            await access.owned(context, definition.owner.namespace);
        } else if (
            claims.installationId !== definition.owner.installationId ||
            canonicalizeIJson(claims.source) !== canonicalizeIJson(selected.installation.installation.approval.source)
        ) {
            throw new EventsError("FORBIDDEN");
        }
        const actor = claims.actor;
        if (actor.kind === "user" || actor.kind === "administrator") {
            const subjectId = await gateway.identities.resolve({ authorityId }, actor.subjectId);
            if (!subjectId) {
                throw new EventsError("FORBIDDEN");
            }
            return { kind: "user", subjectId };
        }
        if (actor.kind === "system") {
            return { kind: "system", authority: authorityId, serviceId: actor.serviceId };
        }
        if (actor.kind === "source") {
            return { kind: "system", authority: selected.installation.installation.authorityId };
        }
        return { kind: "anonymous" };
    };
    const api: EventInitiators = {
        async capture(context, definition, occurrenceId) {
            await services().authority.assertSource(definition);
            return seal(definition, occurrenceId, await captureActor(context, definition));
        },
        async verify(owner, definition, occurrenceId, proof) {
            const claims = await codec.open(proof);
            if (
                canonicalizeIJson(claims.owner) !== canonicalizeIJson(owner) ||
                claims.definitionId !== definition.id ||
                claims.eventType !== definition.eventType ||
                claims.occurrenceId !== occurrenceId
            ) {
                throw new EventsError("FORBIDDEN");
            }
            return { initiator: { kind: claims.actor.kind, reference: proof }, fingerprint: identity(claims.actor) };
        },
        async publication(context, definition, occurrenceId, input) {
            const claims = access.context(context);
            await access.owned(context, definition.owner.namespace);
            if (input.initiatorProof && input.causeDeliveryId) {
                throw new EventsError("INVALID_INPUT");
            }
            if (input.causeDeliveryId) {
                if (claims.actor.kind !== "source") {
                    throw new EventsError("FORBIDDEN");
                }
                const parent = await originParent(
                    stores.db,
                    siteId,
                    claims.actor.installationId,
                    input.causeDeliveryId,
                    claims.actor.source.sourceId,
                );
                const original = parent.initiator ? await codec.open(parent.initiator.reference) : undefined;
                if (original && original.actor.kind !== parent.initiator!.kind) {
                    throw new EventsError("FORBIDDEN");
                }
                return {
                    causation: parent.causation,
                    ...(original ? { proof: await seal(definition, occurrenceId, original.actor) } : {}),
                };
            }
            const causation = await services().authority.ancestry(context);
            if (input.initiatorProof) {
                return { causation, proof: input.initiatorProof };
            }
            return {
                causation,
                ...(claims.actor.kind === "user" || claims.actor.kind === "administrator" || claims.rootRequestId
                    ? { proof: await api.capture(context, definition, occurrenceId) }
                    : {}),
            };
        },
        async resolve(context, reference, targetSourceId) {
            const incoming = access.context(context);
            const claims = await codec.open(reference);
            if (claims.actor.kind !== "user") {
                throw new EventsError("NOT_FOUND");
            }
            const target = await access.route(targetSourceId);
            if (incoming.actor.kind === "source") {
                access.assertOrigin(target, incoming.actor);
            } else {
                await access.administrator(context);
            }
            const authority = target.installation.installation.authorityId;
            return {
                authority,
                subjectId: await gateway.identities.getOrCreate({ authorityId: authority }, claims.actor.subjectId),
            };
        },
    };
    return api;
}
