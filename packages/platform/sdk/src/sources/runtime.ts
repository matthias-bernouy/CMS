import type { AdmittedProviderManifest } from "@bernouy/ulvia-sources/execution";
import { sourceBuild } from "./plan";
import { createProvider } from "ulvia-sdk/provider/createProvider";
import type { CompiledSource, SourceRuntime, SourceRuntimeOptions } from "./interfaces";

/** Hosts retain authentication, authorization, durable execution and listener ownership. */
export function createSource<Dependencies>(
    build: CompiledSource<Dependencies>,
    dependencies: Dependencies,
    options: SourceRuntimeOptions,
): SourceRuntime {
    const runtime = createProvider(sourceBuild(build), dependencies, options);
    return Object.freeze({ source: build.source, fetch: runtime.fetch });
}

/** Host protocol bridge for readiness reports; never publish this projection separately. */
export function sourceExecutionManifest<Dependencies>(build: CompiledSource<Dependencies>): AdmittedProviderManifest {
    return sourceBuild(build).manifest;
}
