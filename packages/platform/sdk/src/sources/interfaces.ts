import type {
    SourceConnection,
    SourceRequirement,
    SourceDelegationPolicy,
    AdmittedSourceRelease,
} from "@bernouy/ulvia-sources";
import type { FeatureDefinition, FeatureServices } from "ulvia-sdk/interfaces/features";
import type { ContractImplementation, HandlerFactories } from "ulvia-sdk/interfaces/providers";
import type { z } from "zod";
import type { ContractHandlers } from "ulvia-sdk/interfaces/handlers";
import type { ProviderRuntimeOptions } from "ulvia-sdk/interfaces/runtime";
import type { SourceInstallationAuthorityReader } from "@bernouy/ulvia-sources/runtime";
import type { SourceSchemaVersions } from "@bernouy/cms-gateway/source";
import type {
    SourceInvocationClaims,
    SourceInvocationTarget,
    SourceReceiverScope,
} from "@bernouy/cms-gateway/source/protocol";

export interface SourceConnectionDefinition
    extends Omit<SourceConnection, "configuration" | "buildVersionRange" | "recovery"> {
    readonly configuration: z.ZodObject;
    readonly buildVersionRange: string;
    readonly recovery?: Omit<NonNullable<SourceConnection["recovery"]>, "compatibleBuildRange"> & {
        readonly compatibleBuildRange: string;
    };
}

export interface SourceDefinition extends Omit<FeatureDefinition, "contractId" | "extends"> {
    readonly sourceId: string;
    readonly hostname?: string;
    readonly publishedAt: string;
    readonly extends?: SourceDefinition;
    readonly connection?: SourceConnectionDefinition;
    readonly requires: readonly SourceRequirement[];
    readonly delegation?: SourceDelegationPolicy;
}

export type SourceFeature<Source extends SourceDefinition> = Omit<Source, "extends"> & {
    readonly contractId: Source["sourceId"];
} & (Source extends { readonly extends: infer Parent extends SourceDefinition }
        ? { readonly extends: SourceFeature<Parent> }
        : {});

export type SourceServices<Source extends SourceDefinition> = FeatureServices<SourceFeature<Source>>;
export type SourceHandlers<Source extends SourceDefinition> = ContractHandlers<SourceFeature<Source>>;
export type SourceHandlerFactories<Source extends SourceDefinition, Dependencies> = HandlerFactories<
    SourceFeature<Source>,
    Dependencies
>;

export interface SourceImplementation<Dependencies> {
    readonly source: SourceDefinition;
    readonly implementation: ContractImplementation<Dependencies>;
}

declare const compiledSource: unique symbol;
export interface CompiledSource<Dependencies> {
    readonly source: AdmittedSourceRelease;
    readonly dependencies: readonly AdmittedSourceRelease[];
    readonly [compiledSource]: Dependencies;
}

declare const compiledSourceInventory: unique symbol;
export interface CompiledSourceInventory<Dependencies> {
    readonly sources: readonly AdmittedSourceRelease[];
    readonly implementations: readonly CompiledSource<Dependencies>[];
    readonly [compiledSourceInventory]: Dependencies;
}

export interface SourceAuthorizationRequest extends SourceInvocationTarget {
    /** Claims retain the signed root capability; only a declared schema resolver may differ here. */
    readonly internalResolver: boolean;
}
export interface SourceRecoveredOperationAuthorization extends SourceInvocationTarget {
    readonly input: Readonly<Record<string, unknown>>;
    readonly phase: "prepare" | "execute";
}
export interface SourceRuntimeOptions
    extends Omit<ProviderRuntimeOptions, "scope" | "authenticate" | "authorize" | "schemaVersions"> {
    readonly scope: SourceReceiverScope;
    readonly installations: SourceInstallationAuthorityReader;
    readonly schemaVersions?: SourceSchemaVersions;
    /** Check the decoded JSON envelope before any live handler or durable admission. Binary streams remain separate. */
    assertAcceptedInput?(claims: SourceInvocationClaims, input: Readonly<Record<string, unknown>>): void;
    authenticate(request: Request): Promise<SourceInvocationClaims | null>;
    authorize(request: SourceAuthorizationRequest): Promise<boolean>;
    /** Required with operations: recheck current actor/origin grants; persisted leases are not authority. */
    readonly authorizeRecoveredOperation?: (request: SourceRecoveredOperationAuthorization) => Promise<boolean>;
    readonly nowSeconds?: () => number;
}
export interface SourceRuntime {
    readonly source: AdmittedSourceRelease;
    readonly fetch: (request: Request) => Promise<Response>;
}
