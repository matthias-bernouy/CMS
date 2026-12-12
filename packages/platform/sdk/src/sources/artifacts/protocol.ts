import { canonicalizeIJson, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import type { SourceImplementationArtifact } from "./interfaces";
import { normalizeSourceRequirements, normalizeSourceDelegation } from "@bernouy/ulvia-sources/execution";

export function parseSourceArtifact(value: unknown): SourceImplementationArtifact {
    const artifact = parseStrictJson(canonicalizeIJson(value), 32 * 1024 * 1024, 64) as SourceImplementationArtifact;
    if (
        !artifact ||
        artifact.kind !== "ulvia-sdk-source-runtime/v1" ||
        Object.keys(artifact).sort().join(",") !== "implementations,kind,sources" ||
        !Array.isArray(artifact.sources) ||
        artifact.sources.length > 512 ||
        !Array.isArray(artifact.implementations) ||
        artifact.implementations.length > 512
    ) {
        throw new TypeError("Invalid source runtime artifact");
    }
    for (const metadata of artifact.sources) {
        if (
            !metadata ||
            Object.keys(metadata).sort().join(",") !== "canonicalJson,digest" ||
            typeof metadata.canonicalJson !== "string" ||
            typeof metadata.digest !== "string"
        ) {
            throw new TypeError("Invalid source runtime descriptor");
        }
    }
    for (const claim of artifact.implementations) {
        if (
            !claim ||
            typeof claim !== "object" ||
            Array.isArray(claim) ||
            Object.keys(claim).some(
                (key) => !["sourceId", "version", "sourceDigest", "apiDigest", "requires", "delegation"].includes(key),
            ) ||
            [claim.sourceId, claim.version, claim.sourceDigest, claim.apiDigest].some(
                (value) => typeof value !== "string",
            ) ||
            !/^sha256:[a-f0-9]{64}$/u.test(claim.sourceDigest) ||
            !/^sha256:[a-f0-9]{64}$/u.test(claim.apiDigest)
        ) {
            throw new TypeError("Invalid native Source runtime claim");
        }
        normalizeSourceRequirements(claim.requires);
        normalizeSourceDelegation(claim.delegation);
    }
    return artifact;
}
