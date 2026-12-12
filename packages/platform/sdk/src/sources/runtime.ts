import { sourceBuild } from "./plan";
import { createImplementationHandler } from "ulvia-sdk/provider/receiver";
import type { CompiledSource, SourceRuntime, SourceRuntimeOptions } from "./interfaces";

/** Hosts retain authentication, authorization, durable execution and listener ownership. */
export function createSource<Dependencies>(
    build: CompiledSource<Dependencies>,
    dependencies: Dependencies,
    options: SourceRuntimeOptions,
): SourceRuntime {
    const execution = sourceBuild(build);
    const fetch = createImplementationHandler(execution, build.source.release.sourceId, dependencies, options);
    return Object.freeze({ source: build.source, fetch });
}
