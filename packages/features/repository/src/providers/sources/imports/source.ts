import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import type { ProviderManifestCatalogue } from "repository/providers/manifests/interfaces/ProviderManifestCatalogue";
import { planSourcePublications } from "repository/exports/providers/sources/index";
import type { SourceCatalogue } from "repository/exports/providers/sources/index";
import type { ProviderRepositorySource } from "../interfaces";
import type { ProviderManifest } from "@bernouy/ulvia-sources/execution";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { sha256Digest } from "@bernouy/binary-media";

export async function importCanonicalSource(
    manifest: ProviderManifest,
    repositories: readonly ProviderRepositorySource[],
    catalogue: SourceCatalogue,
    manifests: ProviderManifestCatalogue,
) {
    if (!manifest.source) {
        throw new TypeError("Import a complete Source release instead of a separate Provider manifest");
    }
    for (const existing of await manifests.list(manifest.providerId)) {
        if (!existing.admission.manifest.source) {
            throw new TypeError("Source identity collides with a private execution authority");
        }
    }
    const reference = {
        kind: "provider-manifest" as const,
        publisherId: manifest.provenance.publisherId,
        id: manifest.providerId,
        version: manifest.version,
        digest: await sha256Digest(new TextEncoder().encode(canonicalizeIJson(manifest))),
    };
    for (const repository of repositories) {
        if (
            !repository.loadSourceRelease ||
            !(await repository.list("provider-manifest")).some(
                (entry) =>
                    entry.id === reference.id &&
                    entry.version === reference.version &&
                    entry.digest === reference.digest,
            )
        ) {
            continue;
        }
        const sources = await repository.loadSourceRelease(reference);
        if (
            !sources.some(
                ({ release, digest }) =>
                    release.sourceId === manifest.source!.sourceId &&
                    release.version === manifest.source!.version &&
                    digest === manifest.source!.digest,
            )
        ) {
            throw new TypeError("Execution view does not match the complete Source release");
        }
        const root = sources.find(
            ({ release, digest }) =>
                release.sourceId === manifest.source!.sourceId &&
                release.version === manifest.source!.version &&
                digest === manifest.source!.digest,
        );
        if (
            !root ||
            canonicalizeIJson((await sourceExecutionProjection(root)).provider) !== canonicalizeIJson(manifest)
        ) {
            throw new TypeError("Connection policy differs from its pinned canonical Source");
        }
        const existing = await manifests.get(manifest.providerId, manifest.version);
        if (existing && existing.admission.digest !== reference.digest) {
            throw new TypeError("Immutable Source execution coordinate differs");
        }
        const planned = await planSourcePublications(catalogue, sources);
        for (const source of planned) {
            await catalogue.publish(source);
        }
        return;
    }
    throw new TypeError("Exact Source release is unavailable from the configured repositories");
}
