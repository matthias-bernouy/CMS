import type { Cache, CacheEntry } from "@bernouy/http-runner";

/** One selection epoch cannot reuse another's rendered pages or inline SVGs, including late fills. */
export function nativeContentCaches() {
    const epochs = new Map<string, Cache>();
    return (head: string): Cache => {
        const found = epochs.get(head);
        if (found) {
            return found;
        }
        const entries = new Map<string, { value: CacheEntry; bytes: number }>();
        let bytes = 0;
        const remove = (key: string) => {
            const previous = entries.get(key);
            if (previous) {
                bytes -= previous.bytes;
                entries.delete(key);
            }
        };
        const cache: Cache = {
            get: (key) => {
                const entry = entries.get(key);
                if (!entry) {
                    return null;
                }
                entries.delete(key);
                entries.set(key, entry);
                return entry.value;
            },
            set: (key, value) => {
                remove(key);
                const size = value.raw.byteLength + value.brotli.byteLength + value.gzip.byteLength;
                if (size > 16 * 1024 * 1024) {
                    return;
                }
                while (entries.size >= 256 || bytes + size > 16 * 1024 * 1024) {
                    remove(entries.keys().next().value!);
                }
                entries.set(key, { value, bytes: size });
                bytes += size;
            },
            delete: remove,
            deleteMatching: (predicate) => {
                for (const key of entries.keys()) {
                    if (predicate(key)) {
                        remove(key);
                    }
                }
            },
        };
        epochs.set(head, cache);
        while (epochs.size > 4) {
            epochs.delete(epochs.keys().next().value!);
        }
        return cache;
    };
}
