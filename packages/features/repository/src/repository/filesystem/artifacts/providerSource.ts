import { PublishedSourceRepository } from "repository/repository/sources/releases/projections/published";
import { LocalSourceReleases } from "repository/repository/sources/releases/filesystem";
import { FilesystemRepositoryCatalogueIndex } from "../catalogueIndex";

/** Canonical published Sources are the sole storage; execution views are derived on demand. */
export class FilesystemProviderRepository extends PublishedSourceRepository {
    constructor(id: string, root: string, index = new FilesystemRepositoryCatalogueIndex(root)) {
        const catalogue = new LocalSourceReleases(root);
        super(id, {
            get: (id, version) => catalogue.get(id, version),
            async list() {
                const refs = await index.list("sources");
                if (refs.length > 512) {
                    throw new TypeError("Source catalogue exceeds its execution bound");
                }
                const result = [];
                let size = 0;
                for (const ref of refs) {
                    const source = await catalogue.get(ref.sourceId!, ref.version);
                    if (!source || source.digest !== ref.digest) {
                        throw new TypeError("Source catalogue changed while reading");
                    }
                    size += source.canonicalJson.length * 2;
                    if (size > 32 * 1024 * 1024) {
                        throw new TypeError("Source execution metadata byte budget exceeded");
                    }
                    result.push(source);
                }
                return result;
            },
            async asset(source, id, limit) {
                const asset = await catalogue.readAsset(source.digest, id);
                if (!asset || asset.size > limit) {
                    return null;
                }
                return new Uint8Array(await asset.arrayBuffer());
            },
        });
    }
}
