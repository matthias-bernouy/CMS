import { resolve, join } from "node:path";
import { readFile } from "node:fs/promises";
import { SourceExecutionRepository } from "@bernouy/repository/sources/execution";
import type { ProviderRepositorySource } from "@bernouy/repository/providers/sources";

export type OfficialBootstrapSources = Readonly<{ providers: ProviderRepositorySource }>;

/** The runtime accepts the source catalogue shipped with its image; legacy formats are maintenance-only. */
export function bundledBootstrapSources(
    root = resolve(import.meta.dir, "../../../../dist/bootstrap"),
): OfficialBootstrapSources {
    return {
        providers: new SourceExecutionRepository("ulvia-bundled", root, () =>
            readFile(join(root, "execution-host.json"), "utf8"),
        ),
    };
}
