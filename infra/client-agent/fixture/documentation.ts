import type { Trace } from "./score";
export function documentationKey(value: unknown): string | undefined {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        return undefined;
    }
    const reference = value as Record<string, unknown>;
    if ([reference.contractId, reference.releaseDigest, reference.path].some((item) => typeof item !== "string")) {
        return undefined;
    }
    return JSON.stringify([reference.contractId, reference.releaseDigest, reference.path]);
}

export function completeDocumentationRead(result: Record<string, unknown>, traces: readonly Trace[]): boolean {
    const reads = traces.filter(
        (trace) =>
            trace.documentationReference === documentationKey(result.reference) &&
            trace.documentationTitle === result.title,
    );
    let offset: number | null = 0;
    for (let part = 0; part < 100 && offset !== null; part++) {
        const read = reads.find((trace) => trace.documentationOffset === offset);
        if (!read) {
            break;
        }
        offset = read.documentationNextOffset ?? (read.documentationNextOffset === null ? null : -1);
    }
    return traces.some((trace) => trace.path.includes("documentation/search")) && reads.length > 0 && offset === null;
}
