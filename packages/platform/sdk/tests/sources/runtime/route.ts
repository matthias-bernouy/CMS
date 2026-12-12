import { admitProviderManifest } from "@bernouy/ulvia-sources/execution";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import type { CompiledSource } from "../../../src/sources/interfaces";
import { sourceBuild } from "../../../src/sources/plan";
import { buildCatalogue } from "../../../src/compiler/catalogue";

/** Test-only bridge while Gateway route storage still uses the predecessor report model. */
export async function sourceRouteBuild<Dependencies>(build: CompiledSource<Dependencies>) {
    const execution = sourceBuild(build);
    const description = (await sourceExecutionProjection(build.source)).provider;
    if (!description) {
        throw new TypeError("Executable Source connection policy is required");
    }
    return {
        ...execution,
        manifest: await admitProviderManifest(description, buildCatalogue(execution.contracts)),
    };
}
