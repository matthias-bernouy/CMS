import type {
    SourceGatewayActor,
    SourceGatewayOptions,
    SourceGatewayRoute,
    SourceGatewayInvoker,
} from "@bernouy/cms-gateway/source";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import type { SourceCredentialStore } from "@bernouy/cms-gateway/source/credentials";
import type { SourceDelegationActor } from "@bernouy/cms-gateway/source/delegation";
import { canonicalizeIJson, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import { eventServiceAuthorized } from "../../eventServices";

/** Browser state is read through the selected Access Source, never from a transport role header. */
export function nativeSourceGatewayAccess(options: {
    scope: SourceScope;
    credentials: Pick<SourceCredentialStore, "state">;
    active(): Promise<boolean>;
    invoker(): SourceGatewayInvoker;
    origin(sourceId: string): Promise<SourceGatewayRoute | null>;
}) {
    const inspectActor = async (actor: SourceDelegationActor): Promise<SourceDelegationActor | null> => {
        if (actor.kind === "anonymous") {
            return { kind: "anonymous" };
        }
        const result = await options.invoker().invoke({
            ...options.scope,
            sourceId: "ulvia/cms.access",
            capabilityId: "inspect-actor",
            actor: { kind: "system", serviceId: "cms-gateway" },
            input: { subjectId: actor.subjectId },
        });
        if (result.kind !== "success") {
            return null;
        }
        const value = parseStrictJson(canonicalizeIJson(result.output, 4), 8192, 4) as Record<string, unknown>;
        if (
            !value ||
            Array.isArray(value) ||
            typeof value !== "object" ||
            Object.keys(value).some(
                (key) => !["state", "subjectId", "administrator", "authorizationRevision"].includes(key),
            ) ||
            value.state !== "authenticated" ||
            value.subjectId !== actor.subjectId ||
            typeof value.administrator !== "boolean" ||
            !Number.isSafeInteger(value.authorizationRevision) ||
            Number(value.authorizationRevision) < 0
        ) {
            return null;
        }
        return {
            kind: value.administrator ? "administrator" : "user",
            subjectId: actor.subjectId,
            authorizationRevision: Number(value.authorizationRevision),
        };
    };
    const credentialFingerprint = async (route: SourceGatewayRoute) => {
        const installation = route.installation.installation;
        const credentialRef = installation.gatewayCredentialRef;
        if (!credentialRef) {
            return null;
        }
        const identity = {
            ...options.scope,
            sourceId: installation.approval.source.sourceId,
            installationId: installation.id,
            direction: "return" as const,
            credentialRef,
        };
        const state = await options.credentials.state(identity);
        return state?.status === "active" && canonicalizeIJson(state.identity) === canonicalizeIJson(identity)
            ? state.fingerprint
            : null;
    };
    const actorAllowed = async (
        actor: SourceGatewayActor,
        capability: Parameters<SourceGatewayOptions["authorize"]>[1],
        route: SourceGatewayRoute,
    ) => {
        if (actor.kind === "system") {
            return (
                eventServiceAuthorized(actor.serviceId, capability) ||
                (actor.serviceId === "cms-edge" &&
                    ((route.requested.sourceId === "ulvia/cms.observability" && capability.id === "logs.append") ||
                        (route.requested.sourceId === "ulvia/cms.monitoring" && capability.id === "metrics.append"))) ||
                (actor.serviceId === "cms-gateway" &&
                    route.requested.sourceId === "ulvia/cms.access" &&
                    capability.id === "inspect-actor") ||
                (actor.serviceId === "ulvia-provider" &&
                    route.requested.sourceId === "ulvia/cms.observability" &&
                    capability.id === "logs.append")
            );
        }
        if (actor.kind === "anonymous") {
            return capability.access === "public";
        }
        if (actor.kind === "source") {
            const origin = await options.origin(actor.source.sourceId);
            return Boolean(
                origin &&
                    origin.installation.installation.id === actor.installationId &&
                    canonicalizeIJson(origin.installation.installation.approval.source) ===
                        canonicalizeIJson(actor.source) &&
                    (await credentialFingerprint(origin)) === actor.credentialFingerprint,
            );
        }
        const current = await inspectActor(actor);
        return Boolean(
            current &&
                current.kind === actor.kind &&
                current.subjectId === actor.subjectId &&
                (actor.authorizationRevision === undefined ||
                    current.authorizationRevision === actor.authorizationRevision) &&
                (capability.access !== "admin" || current.kind === "administrator"),
        );
    };
    const authorize: SourceGatewayOptions["authorize"] = async (actor, capability, route) =>
        route.instanceId === options.scope.instanceId &&
        route.siteId === options.scope.siteId &&
        (await options.active()) === true &&
        (await actorAllowed(actor, capability, route)) &&
        (await options.active()) === true;
    return { authorize, inspectActor, credentialFingerprint };
}
