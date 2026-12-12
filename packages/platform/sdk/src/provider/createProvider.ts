import type { CompiledProvider } from "ulvia-sdk/interfaces/providers";
import type { ProviderRuntime, ProviderRuntimeOptions } from "ulvia-sdk/interfaces/runtime";
import { createImplementationHandler } from "./receiver";

/** Retained host assembly delegates to the same exact-scope receiver as Sources. */
export function createProvider<Dependencies>(
    build: CompiledProvider<Dependencies>,
    dependencies: Dependencies,
    options: ProviderRuntimeOptions,
): ProviderRuntime {
    const fetch = createImplementationHandler(build, build.manifest.manifest.providerId, dependencies, options);
    return Object.freeze({ manifest: build.manifest, contracts: build.implementedContracts, fetch });
}
