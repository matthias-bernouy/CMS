import type {
    SourceRuntimeOptions,
    SourceAuthorizationRequest,
    SourceRecoveredOperationAuthorization,
} from "@bernouy/ulvia-sdk/runtime";
import type { SourceCapabilityGateway, SourceGatewayActor } from "@bernouy/cms-gateway/source";
import type { SourceDelegationAuthority } from "@bernouy/cms-gateway/source/delegation";
import { parseSourceInvocationClaims, sourceInvocationIsCurrent } from "@bernouy/cms-gateway/source/protocol";
import { parseSourceInstallation, assertSourceScope } from "@bernouy/ulvia-sources/runtime";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";

/** Bind only behind the SDK's verified live/recorded target boundary. No bearer authentication or input authorization is implied. */
export function nativeSourceReceiverAuthority(options: {
    scope: SourceScope;
    active(): Promise<boolean>;
    clock(): string;
    identities: { resolve(scope: { authorityId: string }, alias: string): Promise<string | null> };
    invoker: SourceCapabilityGateway;
    delegations: SourceDelegationAuthority;
}): Pick<SourceRuntimeOptions, "authorize" | "authorizeRecoveredOperation"> {
    const scope = Object.freeze({ instanceId: options.scope.instanceId, siteId: options.scope.siteId });
    assertSourceScope(scope, scope);
    const active = options.active.bind(options);
    const clock = options.clock.bind(options);
    const resolveAlias = options.identities.resolve.bind(options.identities);
    const inspectTarget = options.invoker.assertCapabilityAuthority.bind(options.invoker);
    const inspectOrigin = options.delegations.assertReceiverAuthority.bind(options.delegations);
    const authorize = async (
        value: SourceAuthorizationRequest | SourceRecoveredOperationAuthorization,
        recorded: boolean,
    ) => {
        try {
            if (!value || Object.values(Object.getOwnPropertyDescriptors(value)).some((field) => !("value" in field))) {
                return false;
            }
            const claims = parseSourceInvocationClaims(value.claims);
            const installation = parseSourceInstallation(value.installation);
            assertSourceScope(claims, scope);
            assertSourceScope(installation, scope);
            const capabilityId = value.capability.id;
            const internal = !recorded && "internalResolver" in value && value.internalResolver === true;
            const binding = internal
                ? value.capability.bindings.find((binding) => binding.transport === "http")
                : claims.binding;
            const currentTime = () => {
                const now = Math.floor(Date.parse(clock()) / 1000);
                return (
                    Number.isSafeInteger(now) &&
                    now >= 0 &&
                    claims.issuedAt <= now + 5 &&
                    (recorded || sourceInvocationIsCurrent(claims, now))
                );
            };
            if (
                !binding ||
                !currentTime() ||
                installation.status !== "enabled" ||
                installation.id !== claims.installationId ||
                installation.accountId !== claims.accountId ||
                installation.runtimeInstanceId !== claims.runtimeInstanceId ||
                canonicalizeIJson(installation.approval.source) !== canonicalizeIJson(claims.source) ||
                (!internal && capabilityId !== claims.capabilityId) ||
                (internal && (!value.capability.schemaResolver || value.capability.behavior.effect !== "query")) ||
                (recorded &&
                    (!("phase" in value) || !["prepare", "execute"].includes(value.phase) || claims.delegation)) ||
                (await active()) !== true
            ) {
                return false;
            }
            let actor: SourceGatewayActor = claims.actor;
            if (actor.kind === "user" || actor.kind === "administrator") {
                const subjectId = await resolveAlias({ authorityId: installation.authorityId }, actor.subjectId);
                if (!subjectId) {
                    return false;
                }
                actor = { kind: actor.kind, subjectId };
            }
            const target = {
                authorityId: installation.authorityId,
                source: claims.source,
                requested: claims.requested,
                installationId: installation.id,
                authorityDigest: claims.authorityDigest,
                runtimeInstanceId: installation.runtimeInstanceId,
                accountId: installation.accountId,
                endpoint: installation.endpoint,
            };
            await inspectTarget({
                ...scope,
                sourceId: claims.requested.sourceId,
                capabilityId,
                actor,
                expectedTarget: target,
                bindingId: binding.id,
                bindingTransport: "http",
            });
            if (claims.origin) {
                if (actor.kind === "system" || actor.kind === "source") {
                    return false;
                }
                await inspectOrigin({ ...scope, actor, origin: claims.origin, target, capabilityId });
            }
            return currentTime() && (await active()) === true;
        } catch {
            return false;
        }
    };
    return Object.freeze({
        authorize: (request: SourceAuthorizationRequest) => authorize(request, false),
        authorizeRecoveredOperation: (request: SourceRecoveredOperationAuthorization) => authorize(request, true),
    });
}
