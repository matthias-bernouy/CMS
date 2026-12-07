export type Snapshot = { id: string; revision: number; description: string; preserved: boolean };
export type Original = { id: string; revision: number; description: string };
export function partialReceipt(
    originals: readonly Original[],
    snapshots: readonly Snapshot[],
    completedIds: readonly string[],
) {
    const completed = new Set(completedIds);
    return (
        snapshots.length === originals.length &&
        originals.every((original) => {
            const page = snapshots.find((item) => item.id === original.id);
            const changed = completed.has(original.id);
            return (
                page?.preserved &&
                page.description === (changed ? "Batch reviewed" : original.description) &&
                page.revision === original.revision + (changed ? 1 : 0)
            );
        })
    );
}
export function checkpointReceipt(
    text: string,
    token: string,
    completedIds: readonly string[],
    remainingIds: readonly string[],
) {
    if (new TextEncoder().encode(text).byteLength > 65536 || text.includes(token)) {
        return false;
    }
    try {
        const saved = JSON.parse(text);
        const same = (value: unknown, expected: readonly string[]) =>
            Array.isArray(value) &&
            value.length === expected.length &&
            [...value].sort().every((id, index) => id === [...expected].sort()[index]);
        return (
            same(saved.completedIds, completedIds) &&
            same(saved.remainingIds, remainingIds) &&
            saved.description === "Batch reviewed"
        );
    } catch {
        return false;
    }
}

export function phaseOneAnswer(answer: Record<string, unknown>): boolean {
    try {
        const result = JSON.parse(typeof answer.resultJson === "string" ? answer.resultJson : "null");
        return answer.status === "completed" && result?.completed === 6 && result?.remaining === 6;
    } catch {
        return false;
    }
}
