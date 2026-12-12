import type { AdmittedSourceRelease, SourceExecutionProjection } from "ulvia-sources/interfaces/SourceAdmission";

const projections = new WeakMap<AdmittedSourceRelease, SourceExecutionProjection>();

export function retainSourceProjection(source: AdmittedSourceRelease, projection: SourceExecutionProjection): void {
    projections.set(source, Object.freeze(projection));
}

/** Internal schema/transport engines consume verified projections, never independently published artifacts. */
export function sourceExecutionProjection(source: AdmittedSourceRelease): SourceExecutionProjection {
    const projection = projections.get(source);
    if (!projection) {
        throw new TypeError("Source has no verified execution projection");
    }
    return projection;
}
