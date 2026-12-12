import type { SchemaDescriptor, UlviaSchema } from "@bernouy/ulvia-sources/language/schema";
import type { CapabilityDefinition } from "@bernouy/ulvia-sources/language";
import type { ProviderCapabilityInvocationContext } from "cms-gateway/provider/server/dispatch/registry";

/** Host-owned durable scope. Release versions intentionally do not reset a resource seal. */
export interface SchemaVersionScope {
    readonly siteId: string;
    readonly providerId: string;
    readonly installationId: string;
    readonly instanceId: string;
    readonly contractId: string;
    readonly resolverId: string;
}
export interface SchemaVersionStore {
    seal(scope: SchemaVersionScope, descriptor: SchemaDescriptor): Promise<void>;
}
/** Private native receiver bridge. The host checks complete signed scope before writing its seal. */
export type SourceSchemaSeal = (
    resolver: CapabilityDefinition,
    descriptor: SchemaDescriptor,
    context: ProviderCapabilityInvocationContext,
) => Promise<void>;
export type ProviderSchemaResolution = (
    capability: CapabilityDefinition,
    schema: UlviaSchema,
    value: unknown,
    input: unknown,
    context: ProviderCapabilityInvocationContext,
) => Promise<UlviaSchema>;
