import { compileSourceDescriptions } from "./descriptions";
export { compileSourceDescriptions } from "./descriptions";
import { verifySourceReferences } from "@bernouy/ulvia-sources/execution";
import { retainSourceBuild } from "../plan";
import { captureImplementations } from "ulvia-sdk/compiler/implementations/capture";
import { linkSource } from "./link";
import type { SourceDefinition, SourceImplementation, CompiledSource } from "../interfaces";

export async function compileSource<Dependencies>(
    binding: SourceImplementation<Dependencies>,
    dependencies: readonly SourceDefinition[] = [],
): Promise<CompiledSource<Dependencies>> {
    const definition = binding.source;
    if (!definition.connection) {
        throw new TypeError("Executable sources require an explicit connection policy");
    }
    const coordinate = { sourceId: definition.sourceId, version: definition.version };
    const captured = captureImplementations([binding.implementation]);
    if (captured[0]!.contractId !== coordinate.sourceId || captured[0]!.version !== coordinate.version) {
        throw new TypeError("Source declaration disagrees with its code-owned implementation identity");
    }
    const sources = await compileSourceDescriptions([definition, ...dependencies]);
    const source = sources.find(
        ({ release }) => release.sourceId === coordinate.sourceId && release.version === coordinate.version,
    )!;
    await verifySourceReferences(source, sources);
    const execution = await linkSource(captured[0]!, sources);
    const build = Object.freeze({
        source,
        dependencies: Object.freeze(sources.filter((entry) => entry !== source)),
    }) as CompiledSource<Dependencies>;
    retainSourceBuild(build, execution);
    return build;
}
