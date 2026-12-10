import type {
    CollectionCapabilityRequirement,
    CollectionResourceKind,
} from "repository/collections/interfaces/CollectionRelease";

export type UsageConsumer = Readonly<{
    kind: "page" | "bloc" | "collection";
    id: string;
    path?: string;
    revision?: number;
    version?: string;
    digest?: string;
    definitionId?: string;
    draftRevision?: number;
    publishedRevision?: number | null;
    state?: "draft" | "published" | "artifact" | "catalogue";
}>;
type Provenance = { readonly consumer?: UsageConsumer };

export type ResourceUse = Readonly<
    Provenance & {
        type: "resource";
        collectionId: string;
        kind: CollectionResourceKind | "setting";
        id: string;
        location: string;
        scope: "catalogue" | "runtime";
    }
>;
export type CapabilityUse = Readonly<
    Provenance &
        Omit<CollectionCapabilityRequirement, "versionRange"> & {
            versionRange?: string;
            type: "capability";
            /** Explicit alternatives supplied by a host consumer, not authored collection requirements. */
            alternatives?: readonly Readonly<{ capabilityId: string; versionRange?: string }>[];
            location: string;
            scope: "catalogue" | "runtime";
        }
>;
export type BindingUse = Readonly<
    Provenance & {
        type: "binding";
        contractId: string;
        bindingPath: string;
        location: string;
        scope: "catalogue" | "runtime";
    }
>;
export type UsageReference = ResourceUse | CapabilityUse | BindingUse;
export type UsageContributor = Readonly<{
    id: string;
    snapshot(siteId: string): Promise<
        Readonly<{
            revision: string;
            complete: boolean;
            references: readonly UsageReference[];
            unknown?: readonly string[];
        }>
    >;
}>;
export type UsageInventory = Readonly<{
    siteId: string;
    complete: boolean;
    references: readonly UsageReference[];
    unknown: readonly string[];
    revisions: Readonly<Record<string, string>>;
    digest: string;
}>;
