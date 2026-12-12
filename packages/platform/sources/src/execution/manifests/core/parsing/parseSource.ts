import { isReleaseDigest } from "@bernouy/ulvia-sources/language";
import { expectRecord, expectString, rejectUnknownKeys } from "../protocol/values";
import { parseResourceIdentifier } from "./identifiers";
import { parseSemVer } from "../versioning/versionRange";
import { ProviderManifestValidationError } from "../protocol/errors";
import type { ProviderManifest } from "../../interfaces/ProviderManifest";

export function parseSource(value: unknown): ProviderManifest["source"] {
    if (value === undefined) {
        return undefined;
    }
    const record = expectRecord(value, "$.source");
    rejectUnknownKeys(record, ["sourceId", "version", "digest", "hostname"], "$.source");
    const digest = expectString(record.digest, "$.source.digest", 71);
    const hostname = expectString(record.hostname, "$.source.hostname", 253);
    if (
        !isReleaseDigest(digest) ||
        !hostname.includes(".") ||
        !hostname.split(".").every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label))
    ) {
        throw new ProviderManifestValidationError("invalid_manifest", "invalid exact Source projection", "$.source");
    }
    return {
        sourceId: parseResourceIdentifier(record.sourceId, "$.source.sourceId"),
        version: parseSemVer(record.version, "$.source.version"),
        digest,
        hostname,
    };
}
