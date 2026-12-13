import type { SourceCredentialAuthenticationOptions } from "../../interfaces/credential-authentication";
import type { SourceCredentialState } from "../../interfaces/credentials";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { snapshot, seconds } from "cms-gateway/protocol/source/fields";
import { credentialReference, authenticationState, authenticationInstallation } from "./capture";

export async function currentCredentialInstallation(
    options: SourceCredentialAuthenticationOptions,
    state: SourceCredentialState,
) {
    if (state.status !== "active") {
        return null;
    }
    const reference = credentialReference(state);
    if ((await options.active(reference)) !== true) {
        return null;
    }
    const value = await options.installations.get(reference);
    if (!value) {
        return null;
    }
    let current = authenticationInstallation(value);
    let renewed = false;
    const installed = current.installation;
    const now = seconds(options.nowSeconds!());
    if (
        installed.status !== "enabled" ||
        Date.parse(installed.updatedAt) > now * 1000 + 5000 ||
        installed.id !== reference.installationId ||
        installed.instanceId !== reference.instanceId ||
        installed.siteId !== reference.siteId ||
        installed.approval.source.sourceId !== reference.sourceId ||
        (state.identity.direction === "forward" ? installed.credentialRef : installed.gatewayCredentialRef) !==
            state.identity.credentialRef
    ) {
        return null;
    }
    // Recheck both mutable records; these fences are authentication evidence, never a dispatch grant.
    for (let pass = 0; pass < 2; pass++) {
        const [authorities, active] = await Promise.all([
            options.installations.authorityState([reference]),
            options.active(reference),
        ]);
        if (active !== true) {
            return null;
        }
        const credential = await options.credentials.state(state.identity);
        if (!credential) {
            return null;
        }
        const keys = authenticationState(credential);
        const frames = snapshot(authorities) as typeof authorities;
        const authority = frames[0];
        if (
            canonicalizeIJson(keys) !== canonicalizeIJson(state) ||
            frames.length !== 1 ||
            !authority ||
            canonicalizeIJson(authority.reference) !== canonicalizeIJson(reference) ||
            authority.authorityDigest !== current.authorityDigest
        ) {
            return null;
        }
        if (authority.revision !== current.revision) {
            if (renewed || authority.revision !== current.revision + 1 || !current.observation) {
                return null;
            }
            const next = authenticationInstallation(await options.installations.get(reference));
            if (
                next.authorityDigest !== current.authorityDigest ||
                next.revision !== authority.revision ||
                !next.observation ||
                next.observation.report.status !== "ready" ||
                Date.parse(next.observation.observedAt) <= Date.parse(current.observation.observedAt) ||
                Date.parse(next.observation.observedAt) > seconds(options.nowSeconds!()) * 1000 + 5000 ||
                canonicalizeIJson(next.observation.report) !== canonicalizeIJson(current.observation.report)
            ) {
                return null;
            }
            // One identical heartbeat may restart both key and installation checks, never skip them.
            current = next;
            renewed = true;
            pass = -1;
        }
    }
    const { observation: _observation, ...authenticated } = current;
    return Object.freeze(authenticated);
}
