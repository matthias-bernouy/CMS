import type { CapabilitySummary } from "./client";
export type CachedSchema = Readonly<{ value: CapabilitySummary; expires: number }>;
/** Optional metadata-only persistence. A cache entry never grants invocation authority. */
export interface SchemaStore {
    read(key: string): CachedSchema | undefined;
    write(key: string, entry: CachedSchema): void;
    clear(): void;
}
