import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { LocalSourceReleases } from "@bernouy/repository/sources";
import { InMemoryReleaseCatalogue } from "@bernouy/repository/contracts/catalogue";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import {
    LocalArtifactFiles,
    LocalWorkflowReleases,
    withRepositoryWriteLock,
} from "@bernouy/repository/repository/filesystem";
import { prepareSourceResource } from "./release/source";

/** Image-owned source releases are admitted without executing source code. */
export async function bootstrapOfficialRepository(
    repositoryRoot: string,
    root = resolve(import.meta.dir, "../../dist/bootstrap"),
): Promise<void> {
    const value = JSON.parse(await readFile(join(root, "index.json"), "utf8"));
    if (
        !value ||
        Object.keys(value).sort().join(",") !== "executionHost,sources,workflows" ||
        value.executionHost !== "execution-host.json" ||
        !Array.isArray(value.sources) ||
        !value.sources.length ||
        value.sources.length > 128 ||
        !Array.isArray(value.workflows) ||
        value.workflows.length > 128 ||
        value.sources.some(
            (path: unknown) => typeof path !== "string" || !/^sources\/[a-z0-9.-]+\/definition\.json$/u.test(path),
        ) ||
        value.workflows.some(
            (path: unknown) => typeof path !== "string" || !/^workflows\/[a-z0-9.-]+\/definition\.json$/u.test(path),
        ) ||
        new Set(value.sources).size !== value.sources.length ||
        new Set(value.workflows).size !== value.workflows.length
    ) {
        throw new Error("Official source bootstrap index is invalid");
    }
    await withRepositoryWriteLock(repositoryRoot, async () => {
        const sources = new LocalSourceReleases(repositoryRoot);
        const catalogue = new InMemoryReleaseCatalogue();
        for (const path of value.sources) {
            const { admission } = await prepareSourceResource(join(root, dirname(path)), sources);
            await sources.publish(admission);
            const api = (await sourceExecutionProjection(admission)).api;
            await catalogue.restore(api.canonicalJson, api.digest, admission.release.publishedAt);
        }
        const files = new LocalArtifactFiles(repositoryRoot);
        for (const path of value.workflows) {
            await new LocalWorkflowReleases(files, { catalogue: async () => catalogue }).publish(
                await readFile(join(root, path), "utf8"),
            );
        }
    });
}
