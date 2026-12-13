import { admitProviderManifest } from "@bernouy/ulvia-sources/execution";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import type { CompiledSource } from "../../../src/sources/interfaces";
import { buildCatalogue } from "../../../src/compiler/catalogue";
import { resolveContract } from "@bernouy/ulvia-sources/language";

/** Test-only bridge while Gateway route storage still uses the predecessor report model. */
export async function sourceRouteBuild<Dependencies>(build: CompiledSource<Dependencies>) {
    const contracts = await Promise.all(
        [build.source, ...build.dependencies].map(async (source) => (await sourceExecutionProjection(source)).api),
    );
    const catalogue = buildCatalogue(contracts);
    const description = (await sourceExecutionProjection(build.source)).provider;
    if (!description) {
        throw new TypeError("Executable Source connection policy is required");
    }
    return {
        contracts,
        implementedContracts: [await resolveContract(catalogue, contracts[0]!)],
        manifest: await admitProviderManifest(description, catalogue),
    };
}
