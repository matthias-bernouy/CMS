import { createHash } from "node:crypto";
import type {
    AdmittedSourceRelease,
    SourceReleaseReader,
    SourceReference,
    ResolvedSource,
} from "@bernouy/ulvia-sources";
import type { StoredSourceInstallation } from "@bernouy/ulvia-sources/runtime";
import { assertAdmittedSource, resolveSource } from "@bernouy/ulvia-sources";
import {
    assertSourceScope,
    validateSourceInstallation,
    parseSourceInstallationReference,
} from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { SourceReceiverScope, SourceInvocationVerifier } from "./interfaces";
import { fields, snapshot, identifier, seconds } from "./fields";
import { parseSourceInvocationClaims, sourceInvocationIsCurrent } from "./claims";

/** Resolve immutable code-owned ancestry once; never retain an installation or authorization result. */
export async function prepareSourceInvocationVerifier(
    source: AdmittedSourceRelease,
    reader: SourceReleaseReader,
    value: SourceReceiverScope,
): Promise<SourceInvocationVerifier> {
    assertAdmittedSource(source);
    const row = fields(snapshot(value), ["instanceId", "siteId", "runtimeInstanceId", "accountId", "authorityId"]);
    const reference = parseSourceInstallationReference({
        instanceId: row.instanceId,
        siteId: row.siteId,
        sourceId: row.authorityId,
        installationId: row.runtimeInstanceId,
    });
    const scope = Object.freeze({
        instanceId: reference.instanceId,
        siteId: reference.siteId,
        authorityId: reference.sourceId,
        runtimeInstanceId: reference.installationId,
        accountId: identifier(row.accountId),
    });
    const view = await resolveSource(reader, source);
    const aliases = new Map<
        string,
        { pin: SourceReference; capabilities: ReadonlyMap<string, ResolvedSource["capabilities"][number]> }
    >();
    let count = 0;
    for (const [index, ancestor] of view.lineage.entries()) {
        const owners = new Set(view.lineage.slice(index).map(({ digest }) => digest));
        const capabilities = view.capabilities.filter(({ owner }) => owners.has(owner.digest));
        count += capabilities.length;
        if (count > 8192) {
            throw new TypeError("Source receiver aliases exceed their capability bound");
        }
        aliases.set(ancestor.release.sourceId, {
            pin: { sourceId: ancestor.release.sourceId, version: ancestor.release.version, digest: ancestor.digest },
            capabilities: new Map(capabilities.map((capability) => [capability.definition.id, capability])),
        });
    }
    const exact = (a: SourceReference, b: SourceReference) => canonicalizeIJson(a) === canonicalizeIJson(b);
    const pin = { sourceId: source.release.sourceId, version: source.release.version, digest: source.digest };
    const checkClaims = (input: unknown, nowSeconds: number, live: boolean) => {
        const claims = parseSourceInvocationClaims(input);
        seconds(nowSeconds);
        if ((live && !sourceInvocationIsCurrent(claims, nowSeconds)) || claims.issuedAt > nowSeconds + 5) {
            throw new TypeError("Expired or future Source invocation lease");
        }
        assertSourceScope(claims, scope);
        if (
            claims.runtimeInstanceId !== scope.runtimeInstanceId ||
            claims.accountId !== scope.accountId ||
            !exact(claims.source, pin)
        ) {
            throw new TypeError("Source invocation target disagrees with receiver scope");
        }
        const requested = aliases.get(claims.requested.sourceId);
        const capability = requested?.capabilities.get(claims.capabilityId);
        if (
            !requested ||
            !exact(requested.pin, claims.requested) ||
            !capability ||
            !capability.definition.bindings.some(
                ({ id, transport }) => id === claims.binding.id && transport === claims.binding.transport,
            )
        ) {
            throw new TypeError("Source invocation does not resolve an exact requested capability binding");
        }
        if (
            (capability.definition.access === "authenticated" && claims.actor.kind === "anonymous") ||
            (capability.definition.access === "admin" && ["anonymous", "user"].includes(claims.actor.kind))
        ) {
            throw new TypeError("Source invocation actor does not meet the capability access level");
        }
        return claims;
    };
    const checkTarget = (input: unknown, current: StoredSourceInstallation, nowSeconds: number, live: boolean) => {
        const claims = checkClaims(input, nowSeconds, live);
        const installed = validateSourceInstallation(current.installation, source);
        assertSourceScope(installed, scope);
        const authorityDigest = `sha256:${createHash("sha256").update(canonicalizeIJson(installed)).digest("hex")}`;
        if (
            !Number.isSafeInteger(current.revision) ||
            current.revision < 1 ||
            installed.status !== "enabled" ||
            installed.authorityId !== scope.authorityId ||
            installed.accountId !== scope.accountId ||
            installed.runtimeInstanceId !== scope.runtimeInstanceId ||
            claims.installationId !== installed.id ||
            claims.authorityDigest !== authorityDigest ||
            current.authorityDigest !== authorityDigest ||
            Date.parse(installed.updatedAt) > (nowSeconds + 5) * 1000
        ) {
            throw new TypeError("Source invocation target disagrees with current approved authority");
        }
        const requested = aliases.get(claims.requested.sourceId);
        const capability = requested?.capabilities.get(claims.capabilityId);
        return Object.freeze({
            claims,
            installation: installed,
            capability: capability!.definition,
            owner: capability!.owner,
        });
    };
    const verifier: SourceInvocationVerifier = {
        source: view,
        checkClaims: (input, nowSeconds) => checkClaims(input, nowSeconds, true),
        check: (input, current, nowSeconds) => checkTarget(input, current, nowSeconds, true),
        checkRecorded: (input, current, nowSeconds) => checkTarget(input, current, nowSeconds, false),
        checkRecordedClaims: (input, nowSeconds) => checkClaims(input, nowSeconds, false),
    };
    return Object.freeze(verifier);
}
