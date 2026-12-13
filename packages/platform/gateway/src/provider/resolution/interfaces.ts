import type { SchemaDescriptor, UlviaSchema } from "@bernouy/ulvia-sources/language/schema";
import type { CapabilityDefinition } from "@bernouy/ulvia-sources/language";
import type { ProviderCapabilityInvocationContext } from "cms-gateway/provider/server/dispatch/registry";

export type { SchemaVersionScope, SchemaVersionStore } from "cms-gateway/protocol/schema/interfaces";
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
