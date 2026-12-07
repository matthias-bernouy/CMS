export type ParallelOptions = Readonly<{ concurrency?: number; signal?: AbortSignal }>;
/** Stop scheduling after failure, await active work, and never retry a callback. */
export async function mapLimit<T, R>(
    items: readonly T[],
    mapper: (item: T, index: number) => Promise<R>,
    options: ParallelOptions = {},
): Promise<R[]> {
    const concurrency = options.concurrency ?? 8;
    if (!Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 16 || items.length > 10000) {
        throw new RangeError("Parallel work requires 1..16 workers and at most 10000 items");
    }
    const results: R[] = new Array(items.length);
    const failures: unknown[] = [];
    let next = 0;
    const work = async () => {
        while (next < items.length && !failures.length) {
            if (options.signal?.aborted) {
                failures.push(options.signal.reason ?? new Error("Work was aborted"));
                break;
            }
            const index = next++;
            try {
                results[index] = await mapper(items[index]!, index);
            } catch (error) {
                failures.push(error);
            }
        }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, work));
    if (failures.length) {
        throw new AggregateError(
            failures,
            "Work stopped; active operations settled. Inspect saved state before continuing.",
        );
    }
    return results;
}
