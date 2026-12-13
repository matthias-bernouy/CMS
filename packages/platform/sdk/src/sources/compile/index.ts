import { compileSourceDescriptions } from "./descriptions";
export { compileSourceDescriptions } from "./descriptions";
import { verifySourceReferences } from "@bernouy/ulvia-sources/execution";
import { retainSourceBuild, retainSourceInventory } from "../plan";
import { captureImplementations } from "ulvia-sdk/compiler/implementations/capture";
import { linkSource } from "./link";
import type { SourceDefinition, SourceImplementation, CompiledSource, CompiledSourceInventory } from "../interfaces";

export async function compileSource<Dependencies>(
    binding: SourceImplementation<Dependencies>,
    dependencies: readonly SourceDefinition[] = [],
): Promise<CompiledSource<Dependencies>> {
    return (await compileSources([binding], dependencies)).implementations[0]!;
}

/** Compile a code-owned inventory once, retaining a separate standalone execution plan for every Source. */
export async function compileSources<Dependencies>(
    bindings: readonly SourceImplementation<Dependencies>[],
    dependencies: readonly SourceDefinition[] = [],
): Promise<CompiledSourceInventory<Dependencies>> {
    if (!bindings.length) {
        throw new TypeError("A Source implementation inventory must not be empty");
    }
    const definitions = bindings.map(({ source }) => source);
    const captured = captureImplementations(bindings.map(({ implementation }) => implementation));
    const coordinates = definitions.map(({ sourceId, version }) => ({ sourceId, version }));
    const seen = new Set<string>();
    for (const [index, coordinate] of coordinates.entries()) {
        const key = `${coordinate.sourceId}\0${coordinate.version}`;
        if (seen.has(key) || !definitions[index]!.connection) {
            throw new TypeError("Executable Sources require unique coordinates and an explicit connection policy");
        }
        seen.add(key);
        if (captured[index]!.contractId !== coordinate.sourceId || captured[index]!.version !== coordinate.version) {
            throw new TypeError("Source declaration disagrees with its code-owned implementation identity");
        }
    }
    const sources = await compileSourceDescriptions([...definitions, ...dependencies]);
    const builds: CompiledSource<Dependencies>[] = [];
    for (const [index, coordinate] of coordinates.entries()) {
        const source = sources.find(
            ({ release }) => release.sourceId === coordinate.sourceId && release.version === coordinate.version,
        )!;
        await verifySourceReferences(source, sources);
        const execution = await linkSource(captured[index]!, sources);
        const build = Object.freeze({
            source,
            dependencies: Object.freeze(sources.filter((entry) => entry !== source)),
        }) as CompiledSource<Dependencies>;
        retainSourceBuild(build, execution);
        builds.push(build);
    }
    const inventory = Object.freeze({
        sources: Object.freeze(sources),
        implementations: Object.freeze(builds),
    }) as CompiledSourceInventory<Dependencies>;
    retainSourceInventory(inventory);
    return inventory;
}
