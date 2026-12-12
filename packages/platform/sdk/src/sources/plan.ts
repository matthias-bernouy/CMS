import type { CompiledImplementations } from "ulvia-sdk/interfaces/providers";
import type { CompiledSource } from "./interfaces";

const plans = new WeakMap<object, unknown>();

export function retainSourceBuild<Dependencies>(
    build: CompiledSource<Dependencies>,
    execution: CompiledImplementations<Dependencies>,
): void {
    plans.set(build, execution);
}

export function sourceBuild<Dependencies>(build: CompiledSource<Dependencies>): CompiledImplementations<Dependencies> {
    const execution = plans.get(build);
    if (!execution) {
        throw new TypeError("Source runtime requires a verified code-owned build");
    }
    return execution as CompiledImplementations<Dependencies>;
}
