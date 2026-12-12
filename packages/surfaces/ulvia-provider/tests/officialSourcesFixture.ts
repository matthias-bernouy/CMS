import { readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { SourceExecutionRepository } from "@bernouy/repository/sources/execution";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import { InMemoryReleaseCatalogue, publishContractSet } from "@bernouy/repository/contracts/catalogue";
import { admitProviderManifestJson } from "@bernouy/ulvia-sources/execution";
import type { CollectionRepositorySource } from "@bernouy/repository/collections/sources";

const root = resolve(import.meta.dir, "../../../runtimes/ulvia-cli/dist/bootstrap/repository");
const providers = new SourceExecutionRepository("official", root, () =>
    readFile(join(root, "execution-host.json"), "utf8"),
);
let pending: ReturnType<typeof load> | undefined;
export function officialSnapshot() {
    return (pending ??= load());
}
async function load() {
    const sources = await providers.readSourceReleases();
    const contracts = await Promise.all(sources.map(async (source) => (await sourceExecutionProjection(source)).api));
    const catalogue = new InMemoryReleaseCatalogue();
    await publishContractSet(catalogue, contracts);
    const manifest = await admitProviderManifestJson(await readFile(join(root, "execution-host.json")), catalogue);
    const collections: CollectionRepositorySource = {
        id: "official",
        list: async () => [],
        getMetadata: async () => {
            throw new Error("No bundled collection");
        },
        get: async () => {
            throw new Error("No bundled collection");
        },
    };
    return {
        providers,
        sources,
        contracts,
        catalogue,
        manifest,
        collections,
        manifestDigest: manifest.digest,
        contractDigests: new Map(contracts.map(({ release, digest }) => [release.contractId, digest])),
    };
}
export async function officialContract(id: string) {
    const contract = (await officialSnapshot()).contracts.find(({ release }) => release.contractId === id);
    if (!contract) {
        throw new Error(`Unknown official Source API: ${id}`);
    }
    return contract;
}
