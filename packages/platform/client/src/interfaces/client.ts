import type { SchemaStore } from "./cache";
export type InputSignature = Readonly<{
    type: "object";
    properties: Readonly<Record<string, unknown>>;
    required: readonly string[];
}>;
export type CapabilitySearchPage = Readonly<{
    items: readonly (Pick<
        CapabilitySummary,
        "contractId" | "id" | "description" | "input" | "inputSchemaOmitted" | "outputShape" | "outputShapeOmitted"
    > & {
        descriptionTruncated?: boolean;
        behavior?: CapabilitySummary["behavior"];
    })[];
    nextCursor: string | null;
}>;
export type ClientOptions = Readonly<{
    origin: string;
    token: () => string | Promise<string>;
    fetch?: typeof fetch;
    timeoutMs?: number;
    maxResponseBytes?: number;
    schemaStore?: SchemaStore;
}>;
export type CapabilitySummary = Readonly<{
    contractId: string;
    contractName: string;
    version: string;
    releaseDigest: string;
    id: string;
    description: string;
    access: string;
    behavior: { effect: "query" | "command"; execution: "sync" | "operation"; idempotency?: string };
    docs: readonly { contractId: string; releaseDigest: string; path: string }[];
    definitionJson?: string;
    input?: InputSignature;
    inputSchemaOmitted?: boolean;
    outputShape?: Readonly<Record<string, unknown>>;
    outputShapeOmitted?: boolean;
}>;
export type CatalogueInput = Readonly<{
    contractId?: string;
    capabilityId?: string;
    query?: string;
    cursor?: string;
    limit?: number;
    includeInput?: boolean;
}>;
export type ContractSummary = Readonly<{
    contractId: string;
    name: string;
    version: string;
    releaseDigest: string;
    description: string;
    capabilityCount: number;
}>;
export type CataloguePage<T = CapabilitySummary> = Readonly<{
    catalogueDigest: string;
    items: readonly T[];
    nextCursor: string | null;
}>;
export type CallOptions = Readonly<{ idempotencyKey?: string; signal?: AbortSignal; binary?: Blob }>;
