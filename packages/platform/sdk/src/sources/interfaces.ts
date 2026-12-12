import type {
    SourceConnection,
    SourceRequirement,
    SourceDelegationPolicy,
    AdmittedSourceRelease,
} from "@bernouy/ulvia-sources";
import type { FeatureDefinition, FeatureServices } from "ulvia-sdk/interfaces/features";
import type { ContractImplementation, ProviderDefinition, HandlerFactories } from "ulvia-sdk/interfaces/providers";
import type { ContractHandlers } from "ulvia-sdk/interfaces/handlers";
import type { ProviderRuntimeOptions } from "ulvia-sdk/interfaces/runtime";

export interface SourceDefinition extends Omit<FeatureDefinition, "contractId" | "extends"> {
    readonly sourceId: string;
    readonly hostname?: string;
    readonly publishedAt: string;
    readonly extends?: SourceDefinition;
    readonly connection?: Pick<ProviderDefinition<never>, keyof SourceConnection>;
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

export type SourceRuntimeOptions = ProviderRuntimeOptions;
export interface SourceRuntime {
    readonly source: AdmittedSourceRelease;
    readonly fetch: (request: Request) => Promise<Response>;
}
