import type { AdmittedSourceRelease, SourceExecutionProjection } from "ulvia-sources/interfaces/SourceAdmission";

interface ProjectionState {
    readonly load: () => Promise<SourceExecutionProjection>;
    pending?: Promise<SourceExecutionProjection>;
}
const projections = new WeakMap<AdmittedSourceRelease, ProjectionState>();

export function retainSourceProjection(
    source: AdmittedSourceRelease,
    load: () => Promise<SourceExecutionProjection>,
): void {
    projections.set(source, { load });
}

/** Transitional callers request an isolated view; ordinary Source admission never constructs it. */
export async function sourceExecutionProjection(source: AdmittedSourceRelease): Promise<SourceExecutionProjection> {
    const state = projections.get(source);
    if (!state) {
        throw new TypeError("Source has no verified execution projection");
    }
    if (!state.pending) {
        state.pending = state
            .load()
            .then((projection) => Object.freeze(projection))
            .catch((error: unknown) => {
                state.pending = undefined;
                throw error;
            });
    }
    return state.pending;
}
