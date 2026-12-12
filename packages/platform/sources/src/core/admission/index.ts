import { exactReference, requirement, connectionRecord, normalizedConnection } from "./fields";
import { verifySourceLineage } from "./lineage";
import { admitContractBundle, verifyStoredContractReleaseJson } from "@bernouy/ulvia-sources/language";
import type { ContractBundleAsset, ContractRelease } from "@bernouy/ulvia-sources/language";
import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import { parseProviderManifest } from "@bernouy/ulvia-sources/execution";
import type { AdmittedSourceRelease, SourceReleaseReader } from "ulvia-sources/interfaces/SourceAdmission";
import type { SourceRelease } from "ulvia-sources/interfaces/SourceRelease";
import { sourceDigest } from "../canonical";
import { assertSourceHostname, assertSourceOrigin } from "../hostname";
import { retainSourceProjection, sourceExecutionProjection } from "../projections";
import { retainSourceAdmission } from "./registry";

const MAX_BYTES = 8 * 1024 * 1024;

export async function admitSourceRelease(
    value: unknown,
    reader: SourceReleaseReader,
    assets: readonly ContractBundleAsset[] = [],
): Promise<AdmittedSourceRelease> {
    return prepareSourceRelease(value, reader, assets);
}

/** Stored metadata verification does not hydrate separately retained document/fixture bytes. */
export async function prepareSourceRelease(
    value: unknown,
    reader: SourceReleaseReader,
    assets: readonly ContractBundleAsset[] | null,
): Promise<AdmittedSourceRelease> {
    const captured = canonicalizeIJson(value);
    if (new TextEncoder().encode(captured).byteLength > MAX_BYTES) {
        throw new TypeError("Source release exceeds its byte limit");
    }
    const input = parseStrictJson(captured, MAX_BYTES, 64) as Record<string, unknown>;
    if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        ["contractId", "providerId", "implementations", "provenance"].some((key) => Object.hasOwn(input, key))
    ) {
        throw new TypeError("Source releases cannot contain legacy artifact identity fields");
    }
    const capturedAssets = assets?.map(({ id, bytes }) => ({
        id,
        bytes: bytes instanceof Blob ? bytes : new Blob([new Uint8Array(bytes)]),
    }));
    const {
        kind,
        protocol,
        sourceId,
        hostname,
        publishedAt,
        connection,
        requires,
        delegation,
        extends: parent,
        ...api
    } = input;
    if (kind !== "source" || protocol !== "ulvia-source/v1" || typeof sourceId !== "string") {
        throw new TypeError("Invalid source release identity or protocol");
    }
    await assertSourceHostname(hostname, sourceId);
    if (!Array.isArray(requires)) {
        throw new TypeError("Source hostname and requirements must be explicit and canonical");
    }
    let inheritance: ContractRelease["extends"];
    if (parent !== undefined) {
        const pin = exactReference(parent);
        const inherited = await reader.get(pin.sourceId, pin.version);
        if (!inherited || inherited.digest !== pin.digest) {
            throw new TypeError("Exact parent source is unavailable");
        }
        const projected = sourceExecutionProjection(inherited).api;
        inheritance = { contractId: pin.sourceId, version: pin.version, digest: projected.digest };
    }
    const apiValue = {
        ...api,
        kind: "contract",
        protocol: "ulvia-provider/v1",
        contractId: sourceId,
        ...(inheritance ? { extends: inheritance } : {}),
    };
    const apiJson = canonicalizeIJson(apiValue);
    const admittedApi = capturedAssets
        ? await admitContractBundle(apiValue, capturedAssets)
        : await verifyStoredContractReleaseJson(apiJson, await sourceDigest(apiJson));
    await verifySourceLineage(admittedApi, reader);
    const requirements = requires.map(requirement);
    const provider = parseProviderManifest({
        ...(connectionRecord(connection) ?? {
            buildVersionRange: ">=1.0.0",
            configuration: { type: "object", properties: {}, required: [] },
            credentialSlots: [],
            endpoint: { allowedOrigins: [`https://${hostname}`] },
        }),
        kind: "provider-manifest",
        protocol: "ulvia-provider/v1",
        schemaDialect: "ulvia-schema/v1",
        providerId: sourceId,
        name: admittedApi.release.name,
        version: admittedApi.release.version,
        provenance: { publisherId: admittedApi.release.publisherId, publishedAt },
        requires: requirements.map(({ sourceId: contractId, ...rest }) => ({ ...rest, contractId })),
        implementations: [
            {
                contractId: sourceId,
                version: admittedApi.release.version,
                digest: admittedApi.digest,
                requires: [],
                ...(delegation ? { delegation } : {}),
            },
        ],
    });
    for (const origin of provider.endpoint.allowedOrigins) {
        assertSourceOrigin(origin, hostname as string);
    }
    const {
        contractId: _id,
        kind: _kind,
        protocol: _protocol,
        extends: _parent,
        ...normalizedApi
    } = admittedApi.release;
    const release: SourceRelease = {
        ...normalizedApi,
        kind: "source",
        protocol: "ulvia-source/v1",
        sourceId,
        hostname: hostname as string,
        publishedAt: provider.provenance.publishedAt,
        requires: provider.requires.map(({ contractId: sourceId, ...rest }) => ({ ...rest, sourceId })),
        ...(parent ? { extends: exactReference(parent) } : {}),
        ...(connection ? { connection: normalizedConnection(provider) } : {}),
        ...(delegation ? { delegation: provider.implementations[0]!.delegation } : {}),
    };
    const canonicalJson = canonicalizeIJson(release);
    const digest = await sourceDigest(canonicalJson);
    const admission: AdmittedSourceRelease = deepFreeze({
        kind: "admitted-source-release",
        release,
        canonicalJson,
        digest,
        fixtureAssets: admittedApi.fixtureAssets,
        documentationAssets: admittedApi.documentationAssets,
    });
    retainSourceProjection(admission, {
        api: admittedApi,
        ...(connection
            ? {
                  provider: parseProviderManifest({
                      ...provider,
                      source: { sourceId, version: release.version, digest, hostname },
                  }),
              }
            : {}),
    });
    retainSourceAdmission(admission);
    return admission;
}
