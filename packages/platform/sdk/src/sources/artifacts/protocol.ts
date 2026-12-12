import { canonicalizeIJson, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import type { SourceImplementationArtifact } from "./interfaces";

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
    return artifact;
}
