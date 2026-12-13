import type { SchemaDescriptor } from "@bernouy/ulvia-sources/language/schema";

/** Immutable v1 hash labels. Renaming them would reset already persisted resource/version seals. */
export interface SchemaVersionScope {
    readonly siteId: string;
    readonly providerId: string;
    readonly installationId: string;
    readonly instanceId: string;
    readonly contractId: string;
    readonly resolverId: string;
}
export interface SchemaVersionStore {
    seal(scope: SchemaVersionScope, descriptor: SchemaVersionMetadata): Promise<void>;
}
export type SchemaVersionMetadata = Pick<SchemaDescriptor, "resourceId" | "version" | "digest">;
