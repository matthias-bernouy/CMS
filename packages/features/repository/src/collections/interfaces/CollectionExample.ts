import type { PageDocument } from "@bernouy/content/page-document";
import type {
    CollectionCapabilityRequirement,
    CollectionTranslationKey,
} from "repository/collections/interfaces/CollectionRelease";

export type { PageDocument } from "@bernouy/content/page-document";

export interface CollectionExamplePreview {
    readonly id: string;
    readonly frame: { readonly width: number; readonly height: number };
}

interface CollectionExampleControl {
    readonly target: string;
    readonly setting: string;
}

/** Immutable source documents. Copying an example never creates a live collection Page. */
export interface CollectionExample {
    readonly id: string;
    readonly label: CollectionTranslationKey;
    readonly description: CollectionTranslationKey;
    readonly document: PageDocument;
    readonly requires: readonly CollectionCapabilityRequirement[];
    readonly previews: readonly CollectionExamplePreview[];
    readonly controls?: readonly CollectionExampleControl[];
}
