import type { CompiledSource, CompiledSourceInventory } from "./interfaces";
import type { ResolvedSource } from "@bernouy/ulvia-sources";
import type { RuntimeCapabilityPlan } from "ulvia-sdk/compiler/plan";
import type { SourceImplementationArtifact } from "./artifacts/interfaces";

export interface SourceRuntimeBuild<Dependencies> {
    readonly view: ResolvedSource;
    readonly claim: SourceImplementationArtifact["implementations"][number];
    readonly plan: readonly RuntimeCapabilityPlan<Dependencies>[];
}

const plans = new WeakMap<object, unknown>();
const inventories = new WeakSet<object>();

export function retainSourceInventory<Dependencies>(value: CompiledSourceInventory<Dependencies>): void {
    inventories.add(value);
}
export function assertSourceInventory<Dependencies>(value: CompiledSourceInventory<Dependencies>): void {
    if (!inventories.has(value)) {
        throw new TypeError("Source inventory requires a verified code-owned build");
    }
}

export function retainSourceBuild<Dependencies>(
    build: CompiledSource<Dependencies>,
    execution: SourceRuntimeBuild<Dependencies>,
): void {
    plans.set(build, execution);
}

export function sourceBuild<Dependencies>(build: CompiledSource<Dependencies>): SourceRuntimeBuild<Dependencies> {
    const execution = plans.get(build);
    if (!execution) {
        throw new TypeError("Source runtime requires a verified code-owned build");
    }
    return execution as SourceRuntimeBuild<Dependencies>;
}
