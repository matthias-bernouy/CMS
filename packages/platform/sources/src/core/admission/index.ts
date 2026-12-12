import { exactReference, requirement } from "./fields";
import { parseSourceApi } from "./api";
import { parseSourceConnection } from "./connection";
import { verifySourceLineage } from "./lineage";
import { retainSourceAdmission } from "./registry";
import type { ContractBundleAsset } from "ulvia-sources/language/core/admission/admitContractBundle";
import { verifyFixtureAssets } from "ulvia-sources/language/core/admission/verifyFixtureAssets";
import { contractAssetDefinitions } from "ulvia-sources/language/documentation/manifest";
import { verifyDocumentation } from "ulvia-sources/language/documentation/verify";
import { canonicalizeIJson } from "ulvia-sources/language/core/protocol/canonical";
import { parseStrictJson } from "ulvia-sources/language/core/protocol/json";
import { deepFreeze } from "ulvia-sources/language/core/protocol/values";
import { parseDateTime } from "ulvia-sources/execution/manifests/core/parsing/identifiers";
import type { AdmittedSourceRelease, SourceReleaseReader } from "ulvia-sources/interfaces/SourceAdmission";
import type { SourceRelease } from "ulvia-sources/interfaces/SourceRelease";
import { sourceDigest } from "../canonical";
import { assertSourceHostname } from "../hostname";
import { retainSourceProjection } from "../projections";
import { projectSourceExecution } from "../execution/projection";
import { normalizeSourceRequirements, normalizeSourceDelegation } from "../execution/policy";

const MAX_BYTES = 8 * 1024 * 1024;

export async function admitSourceRelease(
    value: unknown,
    reader: SourceReleaseReader,
    assets: readonly ContractBundleAsset[] = [],
): Promise<AdmittedSourceRelease> {
    return prepareSourceRelease(value, reader, assets);
}

/** Normalize authored metadata before a host follows bounded asset declarations. */
export async function inspectSourceRelease(value: unknown, reader: SourceReleaseReader): Promise<SourceRelease> {
    return (await prepareSourceRelease(value, reader, null)).release;
}

/** Stored verification does not hydrate separately retained document/fixture bytes. */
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
        ...fields
    } = input;
    if (kind !== "source" || protocol !== "ulvia-source/v1" || typeof sourceId !== "string") {
        throw new TypeError("Invalid source release identity or protocol");
    }
    await assertSourceHostname(hostname, sourceId);
    if (!Array.isArray(requires)) {
        throw new TypeError("Source hostname and requirements must be explicit and canonical");
    }
    const api = parseSourceApi(fields, sourceId, parent !== undefined);
    const normalizedConnection = parseSourceConnection(connection, hostname as string);
    const normalizedDelegation = normalizeSourceDelegation(delegation as SourceRelease["delegation"]);
    const release: SourceRelease = deepFreeze({
        ...api,
        kind: "source",
        protocol: "ulvia-source/v1",
        sourceId,
        hostname: hostname as string,
        publishedAt: parseDateTime(publishedAt, "$.publishedAt"),
        requires: normalizeSourceRequirements(requires.map(requirement)),
        ...(parent === undefined ? {} : { extends: exactReference(parent) }),
        ...(normalizedConnection ? { connection: normalizedConnection } : {}),
        ...(normalizedDelegation ? { delegation: normalizedDelegation } : {}),
    });
    const parents = await verifySourceLineage(release, reader);
    const verified = capturedAssets
        ? await verifyFixtureAssets(contractAssetDefinitions(api), capturedAssets)
        : undefined;
    const documents = verified?.filter((asset) => asset.id.startsWith("docs/"));
    if (documents) {
        await verifyDocumentation(api, documents);
    }
    const canonicalJson = canonicalizeIJson(release);
    if (new TextEncoder().encode(canonicalJson).byteLength > MAX_BYTES) {
        throw new TypeError("Canonical Source release exceeds its byte limit");
    }
    const admission: AdmittedSourceRelease = deepFreeze({
        kind: "admitted-source-release",
        release,
        canonicalJson,
        digest: await sourceDigest(canonicalJson),
        fixtureAssets: verified?.filter((asset) => !asset.id.startsWith("docs/")),
        documentationAssets: documents,
    });
    retainSourceAdmission(admission);
    retainSourceProjection(admission, () => projectSourceExecution(admission, parents[0]));
    return admission;
}
