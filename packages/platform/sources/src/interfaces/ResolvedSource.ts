import type { CapabilityDefinition, ContractEventDefinition, ReleaseDigest } from "@bernouy/ulvia-sources/language";
import type { SourceReference, SourceRelease } from "./SourceRelease";

/** An effective execution view retains each declaration's exact immutable owner. */
export interface ResolvedSource {
    readonly release: SourceRelease;
    readonly digest: ReleaseDigest;
    readonly lineage: readonly Readonly<{ release: SourceRelease; digest: ReleaseDigest }>[];
    readonly capabilities: readonly Readonly<{ owner: SourceReference; definition: CapabilityDefinition }>[];
    readonly events: readonly Readonly<{ owner: SourceReference; definition: ContractEventDefinition }>[];
}
