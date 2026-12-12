import type { SourceInvocationVerifier, SourceInvocationTarget } from "@bernouy/cms-gateway/source/protocol";
import { sourceInvocationIsCurrent } from "@bernouy/cms-gateway/source/protocol";
import type { ProviderInvocationClaims } from "@bernouy/cms-gateway/protocol";
import { parseSourceInstallationReference } from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { SourceRuntimeOptions, SourceAuthorizationRequest } from "../interfaces";

export function currentSourceAuthority(target: SourceInvocationTarget, options: SourceRuntimeOptions) {
    return sourceAuthority(target, options, true);
}
/** Persisted worker intent has no current transport lease; fresh host worker authorization is mandatory. */
export function recordedSourceAuthority(target: SourceInvocationTarget, options: SourceRuntimeOptions) {
    return sourceAuthority(target, options, false);
}
async function sourceAuthority(target: SourceInvocationTarget, options: SourceRuntimeOptions, live: boolean) {
    const now = options.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
    const claims = target.claims;
    if (live && !sourceInvocationIsCurrent(claims, now())) {
        return false;
    }
    const reference = parseSourceInstallationReference({
        instanceId: claims.instanceId,
        siteId: claims.siteId,
        sourceId: claims.source.sourceId,
        installationId: claims.installationId,
    });
    const rows = await options.installations.authorityState([reference]);
    if (
        !Array.isArray(rows) ||
        rows.length !== 1 ||
        !rows[0] ||
        Object.keys(rows[0]).sort().join(",") !== "authorityDigest,reference,revision" ||
        !Number.isSafeInteger(rows[0].revision) ||
        (rows[0].revision as number) < 1 ||
        rows[0].authorityDigest !== claims.authorityDigest ||
        canonicalizeIJson(parseSourceInstallationReference(rows[0].reference)) !== canonicalizeIJson(reference)
    ) {
        return false;
    }
    return !live || sourceInvocationIsCurrent(claims, now());
}

export function sourceAuthorization(
    verifier: SourceInvocationVerifier,
    requests: WeakMap<Request, SourceInvocationTarget>,
    options: SourceRuntimeOptions,
) {
    const now = options.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
    return async (execution: ProviderInvocationClaims, request: Request) => {
        const root = requests.get(request);
        if (
            !root ||
            execution.requestId !== root.claims.requestId ||
            execution.instanceId !== root.claims.instanceId ||
            execution.contractId !== root.claims.requested.sourceId ||
            execution.contractVersion !== root.claims.requested.version
        ) {
            return false;
        }
        try {
            if (!(await currentSourceAuthority(root, options))) {
                return false;
            }
            let authorization: SourceAuthorizationRequest = { ...root, internalResolver: false };
            if (execution.capabilityId !== root.capability.id) {
                const resolved = verifier.source.capabilities.find(
                    ({ definition }) => definition.id === execution.capabilityId,
                );
                const binding = resolved?.definition.bindings.find((binding) => binding.transport === "http");
                if (!resolved?.definition.schemaResolver || !binding) {
                    return false;
                }
                // This is a private resolver check under the authenticated root, never a new signed claim.
                verifier.checkClaims(
                    {
                        ...root.claims,
                        capabilityId: resolved.definition.id,
                        binding: { id: binding.id, transport: "http" },
                    },
                    now(),
                );
                authorization = {
                    ...root,
                    capability: resolved.definition,
                    owner: resolved.owner,
                    internalResolver: true,
                };
            }
            return (
                (await options.authorize(Object.freeze(authorization))) && (await currentSourceAuthority(root, options))
            );
        } catch {
            return false;
        }
    };
}
