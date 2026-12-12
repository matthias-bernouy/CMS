import { AUTHORING_SOURCE_LIMITS } from "./limits";
import { isResourceId } from "@bernouy/ulvia-sources/language/protocol";
import type { PublicationAsset } from "repository/repository/publication/types";
import { CollectionPublicationBuildError } from "../../../core/publicationDiagnostics";
import { parseSourceSnapshot } from "../../snapshot";

export function collectionBuildInput(sourceJson: string, supplied: readonly PublicationAsset[]) {
    let snapshot: ReturnType<typeof parseSourceSnapshot>;
    let definition: unknown;
    try {
        snapshot = parseSourceSnapshot(sourceJson);
        definition = JSON.parse(snapshot.files.find((file) => file.path === "definition.json")!.content);
    } catch (cause) {
        throw invalidSources(
            "collection.source.invalid_json",
            "Invalid collection source snapshot or definition.json",
            "definition.json",
            cause,
        );
    }
    if (
        !definition ||
        typeof definition !== "object" ||
        Array.isArray(definition) ||
        !("collectionId" in definition) ||
        !isResourceId(definition.collectionId)
    ) {
        throw invalidSources("collection.source.identity", "Invalid collection source ID", "definition.json");
    }
    const assets = supplied.map((asset) => ({
        id: asset.id,
        bytes: asset.bytes instanceof Blob ? asset.bytes : new Blob([asset.bytes.slice()]),
    }));
    if (
        assets.length !== snapshot.assets.length ||
        new Set(assets.map((asset) => asset.id)).size !== assets.length ||
        snapshot.assets.some((asset) => !assets.some((entry) => entry.id === asset.path.slice(7)))
    ) {
        throw invalidSources("collection.source.asset_set", "Source asset bytes must match the snapshot exactly");
    }
    let total = 0;
    for (const asset of assets) {
        total += asset.bytes.size;
        if (asset.bytes.size > AUTHORING_SOURCE_LIMITS.assetBytes || total > AUTHORING_SOURCE_LIMITS.assetBundleBytes) {
            throw invalidSources("collection.source.asset_limit", "Collection source assets exceed the build limit");
        }
    }
    return { snapshot, collectionId: definition.collectionId, assets };
}

function invalidSources(code: string, message: string, path?: string, cause?: unknown) {
    return new CollectionPublicationBuildError(
        { code: "invalid_sources", issues: [{ code, message, ...(path ? { path } : {}) }] },
        cause,
    );
}
