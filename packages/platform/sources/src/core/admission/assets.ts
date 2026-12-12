import type { ContractBundleAsset } from "ulvia-sources/language/core/admission/admitContractBundle";
import type { ContractFixtureAssetDefinition } from "ulvia-sources/language/interfaces/ContractRelease";
import { DEFAULT_RELEASE_LIMITS } from "ulvia-sources/language/core/protocol/limits";
import { DOCUMENTATION_LIMITS } from "ulvia-sources/language/documentation/manifest";

export const SOURCE_FIXTURE_LIMITS = Object.freeze({
    assetBytes: 8 * 1024 * 1024,
    assetBundleBytes: 64 * 1024 * 1024,
});

/** Fixture examples have smaller memory bounds than streamed business binary values. */
export function assertSourceFixtures(fixtures: readonly ContractFixtureAssetDefinition[] = []) {
    if (
        fixtures.some(({ byteLength }) => byteLength > SOURCE_FIXTURE_LIMITS.assetBytes) ||
        fixtures.reduce((total, { byteLength }) => total + byteLength, 0) > SOURCE_FIXTURE_LIMITS.assetBundleBytes
    ) {
        throw new TypeError("Source fixtures exceed the 8 MiB per-file or 64 MiB total byte bound");
    }
}

/** Snapshot once, synchronously, with bounds checked before each mutable-buffer copy. */
export function captureSourceAssets(assets: readonly ContractBundleAsset[] | null) {
    if (assets === null) {
        return undefined;
    }
    if (
        !Array.isArray(assets) ||
        assets.length > DEFAULT_RELEASE_LIMITS.maxFixtureAssets + DOCUMENTATION_LIMITS.documents
    ) {
        throw new TypeError("Source asset count exceeds its bound");
    }
    const count = assets.length;
    const result: { id: string; bytes: Blob }[] = [];
    let fixtures = 0;
    let documents = 0;
    for (let index = 0; index < count; index++) {
        const { id, bytes } = assets[index]!;
        if (typeof id !== "string" || id.length > 512 || !(bytes instanceof Blob || bytes instanceof Uint8Array)) {
            throw new TypeError("Invalid Source asset");
        }
        const size = bytes instanceof Blob ? bytes.size : bytes.byteLength;
        if (id.startsWith("docs/")) {
            documents += size;
            if (size > DOCUMENTATION_LIMITS.documentBytes || documents > DOCUMENTATION_LIMITS.totalBytes) {
                throw new TypeError("Source documents exceed their byte bound");
            }
        } else {
            fixtures += size;
            if (size > SOURCE_FIXTURE_LIMITS.assetBytes || fixtures > SOURCE_FIXTURE_LIMITS.assetBundleBytes) {
                throw new TypeError("Source fixtures exceed their byte bound");
            }
        }
        result.push({ id, bytes: bytes instanceof Blob ? bytes : new Blob([new Uint8Array(bytes)]) });
    }
    return result;
}
