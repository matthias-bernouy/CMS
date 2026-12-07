import type { Trace } from "./score";
import type { Page } from "./missions";
export function verifiedPages(traces: readonly Trace[], pages: readonly Page[]): boolean {
    return pages.every((page) =>
        traces.some(
            (trace) =>
                trace.path.endsWith("/pages/get") &&
                trace.status === 200 &&
                trace.pageId === page.id &&
                trace.pageRevision === page.revision,
        ),
    );
}
/** An update must use a revision read after concurrent work, never a guessed increment. */
export function conflictEvidence(traces: readonly Trace[], id: string): boolean {
    let firstRevision: number | undefined;
    let freshRevision: number | undefined;
    for (const trace of traces) {
        if (trace.pageId !== id) {
            continue;
        }
        if (trace.path.endsWith("/pages/get") && trace.status === 200) {
            if (firstRevision === undefined) {
                firstRevision = trace.pageRevision;
            } else if (trace.pageRevision !== firstRevision) {
                freshRevision = trace.pageRevision;
            }
        }
        if (
            trace.path.endsWith("/pages/update") &&
            trace.status === 200 &&
            freshRevision !== undefined &&
            trace.expectedRevision === freshRevision
        ) {
            return true;
        }
    }
    return false;
}
