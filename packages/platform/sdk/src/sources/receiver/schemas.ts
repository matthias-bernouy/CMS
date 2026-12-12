import type { SourceSchemaSeal } from "@bernouy/cms-gateway/provider/server";
import type { SourceInvocationVerifier, SourceInvocationTarget } from "@bernouy/cms-gateway/source/protocol";
import { SourceInvocationRefused } from "@bernouy/cms-gateway/source/protocol";
import type { SourceRuntimeOptions } from "../interfaces";
import { currentSourceAuthority } from "./authorization";

/** Native seals use the actual declaring Source and installation, without inventing a reverse connection. */
export function sourceSchemaSeal(
    verifier: SourceInvocationVerifier,
    requests: WeakMap<Request, SourceInvocationTarget>,
    options: SourceRuntimeOptions,
): SourceSchemaSeal | undefined {
    if (!options.schemaVersions) {
        return;
    }
    return async (resolver, descriptor, context) => {
        const request = context.http?.transportRequest;
        const target = request ? requests.get(request) : undefined;
        const resolved = verifier.source.capabilities.find(({ definition }) => definition.id === resolver.id);
        const binding = resolved?.definition.bindings.find(({ transport }) => transport === "http");
        if (
            !target ||
            !context.sourceInvocation ||
            context.sourceInvocation.requestId !== target.claims.requestId ||
            !resolved?.definition.schemaResolver ||
            !binding
        ) {
            throw new SourceInvocationRefused();
        }
        verifier.checkClaims(
            { ...target.claims, capabilityId: resolver.id, binding: { id: binding.id, transport: "http" } },
            (options.nowSeconds ?? (() => Math.floor(Date.now() / 1000)))(),
        );
        if (!(await currentSourceAuthority(target, options))) {
            throw new SourceInvocationRefused();
        }
        const installation = target.installation;
        await options.schemaVersions!.seal({
            instanceId: target.claims.instanceId,
            siteId: target.claims.siteId,
            actor: target.claims.actor,
            target: {
                source: target.claims.source,
                requested: resolved.owner,
                owner: resolved.owner,
                capabilityId: resolver.id,
                authorityId: installation.authorityId,
                installationId: installation.id,
                authorityDigest: target.claims.authorityDigest,
                runtimeInstanceId: installation.runtimeInstanceId,
                accountId: installation.accountId,
                endpoint: installation.endpoint,
            },
            descriptor,
        });
        if (!(await currentSourceAuthority(target, options))) {
            throw new SourceInvocationRefused();
        }
    };
}
