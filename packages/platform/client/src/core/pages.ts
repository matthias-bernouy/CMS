export type PageBatch<T> = Readonly<{ items: readonly T[]; nextCursor?: string | null }>;
export type PageOptions = Readonly<{ maxPages?: number; maxItems?: number; maxBytes?: number; signal?: AbortSignal }>;
/** Collect bounded result data, rejecting repeated cursors rather than looping forever. */
export async function collectPages<T>(
    fetchPage: (cursor: string | undefined) => Promise<PageBatch<T>>,
    options: PageOptions = {},
): Promise<T[]> {
    const maxPages = options.maxPages ?? 100;
    const maxItems = options.maxItems ?? 1000;
    const maxBytes = options.maxBytes ?? 8 * 1024 * 1024;
    if (
        !Number.isSafeInteger(maxPages) ||
        maxPages < 1 ||
        maxPages > 1000 ||
        !Number.isSafeInteger(maxItems) ||
        maxItems < 1 ||
        maxItems > 10000 ||
        !Number.isSafeInteger(maxBytes) ||
        maxBytes < 1 ||
        maxBytes > 64 * 1024 * 1024
    ) {
        throw new RangeError("Invalid pagination resource limits");
    }
    const items: T[] = [];
    const seen = new Set<string>();
    let cursor: string | undefined;
    let bytes = 0;
    for (let count = 0; count < maxPages; count++) {
        options.signal?.throwIfAborted();
        const page = await fetchPage(cursor);
        options.signal?.throwIfAborted();
        if (!Array.isArray(page.items) || (page.nextCursor != null && typeof page.nextCursor !== "string")) {
            throw new TypeError("A page must contain items and an optional string cursor");
        }
        bytes += new TextEncoder().encode(JSON.stringify(page.items)).byteLength;
        if (items.length + page.items.length > maxItems || bytes > maxBytes) {
            throw new RangeError("Pagination item or byte budget exceeded");
        }
        for (const item of page.items) {
            items.push(item);
        }
        if (page.nextCursor == null) {
            return items;
        }
        if (!page.nextCursor || page.nextCursor.length > 4096 || seen.has(page.nextCursor)) {
            throw new Error("Pagination returned an invalid or repeated cursor");
        }
        seen.add(page.nextCursor);
        cursor = page.nextCursor;
    }
    throw new RangeError("Pagination page budget exceeded");
}
