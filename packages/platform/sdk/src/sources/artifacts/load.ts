import { canonicalizeIJson, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import { verifyStoredSourceReleaseJson } from "@bernouy/ulvia-sources";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import type { ContractImplementation, CompiledImplementations } from "ulvia-sdk/interfaces/providers";
import { captureImplementations } from "ulvia-sdk/compiler/implementations/capture";
import { linkImplementations } from "ulvia-sdk/compiler/implementations/link";
import type { SourceImplementationArtifact } from "./interfaces";

/** Attach captured executors without compiling Zod schemas or reading source documents. */
export async function loadSourceImplementations<Dependencies>(
    implementations: readonly ContractImplementation<Dependencies>[],
    value: unknown,
): Promise<CompiledImplementations<Dependencies>> {
    const captured = captureImplementations(implementations);
    const artifact = parseArtifact(value);
    const sources: AdmittedSourceRelease[] = [];
    const coordinates = new Set<string>();
    const reader = {
        get: async (id: string, version: string) =>
            sources.find(({ release }) => release.sourceId === id && release.version === version) ?? null,
    };
    for (const metadata of artifact.sources) {
        const source = await verifyStoredSourceReleaseJson(metadata.canonicalJson, metadata.digest, reader);
        const key = `${source.release.sourceId}@${source.release.version}`;
        if (coordinates.has(key)) {
            throw new TypeError("Duplicate runtime source coordinate");
        }
        coordinates.add(key);
        sources.push(source);
    }
    const build = await linkImplementations(
        captured,
        await Promise.all(sources.map(async (source) => (await sourceExecutionProjection(source)).api)),
    );
    const claims = await Promise.all(
        artifact.implementations.map(async ({ sourceId: contractId, sourceDigest, apiDigest: digest, ...claim }) => {
            const source = sources.find(
                ({ release }) => release.sourceId === contractId && release.version === claim.version,
            );
            if (
                !source ||
                !source.release.connection ||
                source.digest !== sourceDigest ||
                (await sourceExecutionProjection(source)).api.digest !== digest
            ) {
                throw new TypeError("Source runtime claims do not match exact verified declarations");
            }
            return { ...claim, contractId, digest };
        }),
    );
    if (canonicalizeIJson(claims) !== canonicalizeIJson(build.implementations)) {
        throw new TypeError("Source runtime claims differ from captured executable support");
    }
    return build;
}

function parseArtifact(value: unknown): SourceImplementationArtifact {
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
