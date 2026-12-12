import type { SourceInstallationDocument, SourceInstallationHeader } from "../interfaces/documents";
import type { SourceInstallationReference, StoredSourceInstallation } from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import { installationRecord, installationReference, referenceKey, object } from "./state";

const SOURCE_RECORD_BYTES = 1024 * 1024;

export async function sourceInstallationDocument(value: StoredSourceInstallation): Promise<SourceInstallationDocument> {
    const stored = await installationRecord(value.installation, value.revision, value.observation);
    if (stored.authorityDigest !== value.authorityDigest) {
        throw new TypeError("Source installation authority digest mismatch");
    }
    const reference = installationReference(stored.installation);
    const canonicalJson = canonicalizeIJson({ format: "ulvia-source-installation-record/v1", ...stored });
    const bytes = Buffer.byteLength(canonicalJson);
    if (bytes > SOURCE_RECORD_BYTES) {
        throw new TypeError("Source installation record exceeds its byte bound");
    }
    return {
        _id: referenceKey(reference),
        ...reference,
        revision: value.revision,
        authorityDigest: stored.authorityDigest,
        canonicalJson,
        bytes,
    };
}

export function sourceInstallationHeader(value: SourceInstallationHeader): SourceInstallationHeader {
    const { _id, instanceId, siteId, sourceId, installationId, revision, authorityDigest, bytes } = value;
    if (
        _id !== referenceKey({ instanceId, siteId, sourceId, installationId }) ||
        !Number.isSafeInteger(revision) ||
        revision < 1 ||
        typeof authorityDigest !== "string" ||
        !/^sha256:[a-f0-9]{64}$/u.test(authorityDigest) ||
        !Number.isSafeInteger(bytes) ||
        bytes < 1 ||
        bytes > SOURCE_RECORD_BYTES
    ) {
        throw new TypeError("Corrupt native Source installation header");
    }
    return { _id, instanceId, siteId, sourceId, installationId, revision, authorityDigest, bytes };
}

export async function readSourceInstallationDocument(
    value: SourceInstallationDocument,
    reference?: SourceInstallationReference,
): Promise<StoredSourceInstallation> {
    const header = sourceInstallationHeader(value);
    if (
        typeof value.canonicalJson !== "string" ||
        Buffer.byteLength(value.canonicalJson) !== header.bytes ||
        (reference && referenceKey(reference) !== header._id)
    ) {
        throw new TypeError("Corrupt native Source installation body or coordinate");
    }
    const row = object(parseStrictJson(value.canonicalJson, SOURCE_RECORD_BYTES, 34), [
        "format",
        "installation",
        "revision",
        "authorityDigest",
        "observation",
    ]);
    if (row.format !== "ulvia-source-installation-record/v1") {
        throw new TypeError("Invalid native Source installation record format");
    }
    const stored = await installationRecord(
        row.installation as StoredSourceInstallation["installation"],
        row.revision as number,
        row.observation as StoredSourceInstallation["observation"],
    );
    if (
        stored.revision !== header.revision ||
        referenceKey(installationReference(stored.installation)) !== header._id ||
        stored.authorityDigest !== row.authorityDigest ||
        stored.authorityDigest !== header.authorityDigest ||
        canonicalizeIJson({ format: "ulvia-source-installation-record/v1", ...stored }) !== value.canonicalJson
    ) {
        throw new TypeError("Corrupt native Source installation record integrity");
    }
    return stored;
}
