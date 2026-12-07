import type { CollectionDigest } from "repository/collections/interfaces/CollectionAdmission";

/** Hash proofs survive heavy-object eviction without retaining canonical text or release graphs. */
export class VerifiedCollectionDocuments {
    private readonly digests = new Map<string, CollectionDigest>();
    private bytes = 0;
    constructor(
        private readonly maximumEntries = 256,
        private readonly maximumBytes = 256 * 1024,
    ) {
        if (
            !Number.isSafeInteger(maximumEntries) ||
            maximumEntries < 1 ||
            maximumEntries > 256 ||
            !Number.isSafeInteger(maximumBytes) ||
            maximumBytes < 1 ||
            maximumBytes > 256 * 1024
        ) {
            throw new RangeError("Invalid collection verification proof budget");
        }
    }

    get(path: string, digest: string): CollectionDigest | undefined {
        const known = this.digests.get(path);
        if (known !== digest) {
            this.delete(path);
            return undefined;
        }
        this.digests.delete(path);
        this.digests.set(path, known);
        return known;
    }

    set(path: string, digest: CollectionDigest): void {
        this.delete(path);
        this.digests.set(path, digest);
        this.bytes += Buffer.byteLength(path) + Buffer.byteLength(digest);
        while (this.digests.size > this.maximumEntries || this.bytes > this.maximumBytes) {
            this.delete(this.digests.keys().next().value!);
        }
    }

    delete(path: string): void {
        const old = this.digests.get(path);
        if (old) {
            this.bytes -= Buffer.byteLength(path) + Buffer.byteLength(old);
            this.digests.delete(path);
        }
    }
}
