import { verifySourceReleaseGraphJson } from "@bernouy/ulvia-sources";
import { resourcePublisher } from "@bernouy/ulvia-sources/language/protocol";
import { contractAssetDefinitions } from "@bernouy/ulvia-sources/language/documentation";
import type { RemoteCoordinate, RepositoryDownloadAsset } from "../types";

/** Native downloads verify all metadata and exact lineage before following asset declarations. */
export class SourceDownloads {
    constructor(
        private readonly metadata: (coordinate: RemoteCoordinate) => Promise<{ bytes: Uint8Array; digest: string }>,
        private readonly bytes: (path: string, definition: RepositoryDownloadAsset) => Promise<Blob | Uint8Array>,
    ) {}
    async read(coordinate: RemoteCoordinate, bytes: string | Uint8Array, digest: string) {
        if (coordinate.kind !== "source") {
            throw new Error("Expected a Source reference");
        }
        const source = await verifySourceReleaseGraphJson(bytes, digest, async (pin) => {
            const parent = await this.metadata({
                kind: "source",
                publisherId: resourcePublisher(pin.sourceId),
                id: pin.sourceId,
                version: pin.version,
            });
            if (parent.digest !== pin.digest) {
                throw new TypeError("Source parent response digest mismatch");
            }
            return parent.bytes;
        });
        if (
            source.release.sourceId !== coordinate.id ||
            source.release.publisherId !== coordinate.publisherId ||
            source.release.version !== coordinate.version
        ) {
            throw new TypeError("Source response coordinate mismatch");
        }
        return source;
    }
    async asset(coordinate: RemoteCoordinate, expectedDigest: string, assetId: string) {
        if (coordinate.kind !== "source") {
            throw new Error("Expected a Source asset reference");
        }
        const response = await this.metadata(coordinate);
        if (response.digest !== expectedDigest) {
            throw new Error("Source asset release digest mismatch");
        }
        const source = await this.read(coordinate, response.bytes, expectedDigest);
        const definition = contractAssetDefinitions(source.release).find((asset) => asset.id === assetId);
        if (!definition) {
            throw new Error("Source asset is unavailable");
        }
        const path = `v1/assets/source/${[coordinate.publisherId, coordinate.id, coordinate.version, assetId].map(encodeURIComponent).join("/")}`;
        return this.bytes(path, definition);
    }
}
