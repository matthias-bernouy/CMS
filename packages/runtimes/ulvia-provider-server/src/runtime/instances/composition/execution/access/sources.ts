import { createHash } from "node:crypto";
import { GatewayError } from "@bernouy/cms-gateway";
import { SourceGatewayError, sourceTargetPin } from "@bernouy/cms-gateway/source";
import type { SourceGatewayActor, SourceGatewayInvocation, SourceGatewayRoute } from "@bernouy/cms-gateway/source";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import { parseSourceInvocationClaims } from "@bernouy/cms-gateway/source/protocol";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { createNativeSourceGateway } from "../../../../gateway/native/sources";

type NativeGateway = Awaited<ReturnType<typeof createNativeSourceGateway>>;
type Call = Omit<SourceGatewayInvocation, "instanceId" | "sourceId"> & { contractId: string };
export type ExecutionGateway = ReturnType<typeof executionGateway>;

// A local installation ID can also be chosen by an unrelated Source in the same site.
export function executionOwnerKey(sourceId: string, installationId: string) {
    return createHash("sha256")
        .update(JSON.stringify([sourceId, installationId]))
        .digest("hex");
}

/** The guest SDK names APIs by contractId. Resolve and authorize calls only through native selections. */
export function executionGateway(native: NativeGateway) {
    const { scope, routes } = native;
    const assertSite = (siteId: string) => {
        if (scope.siteId !== siteId) {
            throw new GatewayError("not_authorized", "Foreign execution site");
        }
    };
    const resolve = (siteId: string, sourceId: string) => {
        assertSite(siteId);
        return routes.resolve(scope, sourceId);
    };
    const ownerRoute = async (siteId: string, key: string) => {
        assertSite(siteId);
        const selected = await native.selections.get(scope);
        const pin = selected?.selections.find((item) => executionOwnerKey(item.sourceId, item.installationId) === key);
        if (!pin) {
            return null;
        }
        const route = await resolve(siteId, pin.sourceId);
        return route &&
            route.selection.installationId === pin.installationId &&
            route.source.release.sourceId === pin.sourceId
            ? route
            : null;
    };
    const machine = async (route: SourceGatewayRoute) => {
        const credentialFingerprint = await native.credentialFingerprint(route);
        if (!credentialFingerprint || !(await routes.isCurrent(route))) {
            throw new GatewayError("not_authorized", "Execution Source authority changed");
        }
        return {
            kind: "source" as const,
            source: route.installation.installation.approval.source,
            installationId: route.selection.installationId,
            credentialFingerprint,
        };
    };
    return {
        scope,
        siteId: scope.siteId,
        identities: native.identities,
        inspectActor: native.inspectActor,
        delegations: native.delegations,
        machine,
        ownerRoute,
        routes: { resolve, isCurrent: routes.isCurrent.bind(routes) },
        installations: {
            async get(ref: { siteId: string; installationId: string }) {
                return (await ownerRoute(ref.siteId, ref.installationId))?.installation;
            },
        },
        async selectedIds() {
            return (await native.selections.get(scope))?.selections.map((pin) => pin.sourceId) ?? [];
        },
        async assertCurrent(
            context: ProviderCapabilityInvocationContext,
            route: SourceGatewayRoute,
            actor: SourceGatewayActor,
        ) {
            const claims = parseSourceInvocationClaims(context.sourceInvocation);
            const target = sourceTargetPin(route);
            if (
                claims.instanceId !== scope.instanceId ||
                claims.siteId !== scope.siteId ||
                claims.requestId !== context.requestId ||
                claims.capabilityId !== context.invocation?.capabilityId ||
                claims.binding.id !== context.invocation.bindingId ||
                claims.requested.sourceId !== context.invocation.contractId ||
                claims.requested.version !== context.contractVersion ||
                claims.installationId !== target.installationId ||
                claims.authorityDigest !== target.authorityDigest ||
                claims.accountId !== target.accountId ||
                claims.runtimeInstanceId !== target.runtimeInstanceId ||
                claims.origin ||
                claims.rootRequestId ||
                canonicalizeIJson(claims.source) !== canonicalizeIJson(target.source) ||
                canonicalizeIJson(claims.requested) !== canonicalizeIJson(target.requested) ||
                (actor.kind === "administrator"
                    ? claims.actor.kind !== "administrator" || claims.actor.subjectId !== context.subjectId
                    : actor.kind !== "source" || canonicalizeIJson(actor) !== canonicalizeIJson(claims.actor))
            ) {
                throw new GatewayError("not_authorized", "Execution scope or Source approval changed");
            }
            await native.invoker.assertCapabilityAuthority({
                ...scope,
                actor,
                sourceId: claims.requested.sourceId,
                capabilityId: claims.capabilityId,
                bindingId: claims.binding.id,
                bindingTransport: claims.binding.transport,
                expectedTarget: target,
            });
        },
        invoker: {
            async resolveContract({ siteId, contractId }: { siteId: string; contractId: string }) {
                const route = await resolve(siteId, contractId);
                if (!route) {
                    throw new GatewayError("not_selected", "Execution Source is unavailable");
                }
                const source =
                    route.source.digest === route.requested.digest
                        ? route.source
                        : await native.sources.get(contractId, route.requested.version);
                if (!source || source.digest !== route.requested.digest) {
                    throw new GatewayError("stale_route", "Execution API changed");
                }
                return { ...(await sourceExecutionProjection(source)).api, expectedTarget: sourceTargetPin(route) };
            },
            async invoke({ siteId, contractId, ...call }: Call) {
                assertSite(siteId);
                if (call.actor.kind !== "source") {
                    throw new GatewayError("not_authorized", "Execution requires a Source actor");
                }
                try {
                    return await native.invoker.invoke({ ...call, ...scope, sourceId: contractId });
                } catch (error) {
                    if (error instanceof SourceGatewayError && error.code === "invalid_input") {
                        throw new GatewayError("invalid_input", error.message, error.requestId);
                    }
                    throw error;
                }
            },
        },
    };
}
