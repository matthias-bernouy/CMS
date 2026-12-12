import type { PageDocument } from "@bernouy/content/page-document";
import type { CollectionResourceDeprecation } from "./CollectionRelease";
import type {
    CollectionCapabilityRequirement,
    CollectionTranslationKey,
} from "repository/collections/interfaces/CollectionRelease";
import type { CmsBrowserRuntimeAbi } from "@bernouy/content/runtime-abi";
import type {
    BlocSettingControl,
    BlocSettingItem,
    BlocSettingOption,
    BlocSettingVisibilityRule,
    BlocSettingVisibilityValue,
    BlocBrowserCapabilities,
    ManagedNativeAttributeConstraint,
    ManagedNativeElement,
    ManagedNativeElementTag,
    MediaAccept,
    PageNativeContentProfile,
    PageSlot,
    PageSlotAccept,
} from "@bernouy/content/page-document";

export type CollectionSlot = PageSlot;
export type CollectionSlotAccept = PageSlotAccept;
export type CollectionNativeContentProfile = PageNativeContentProfile;
export type CollectionMediaAccept = MediaAccept;
export type CollectionManagedNativeElementTag = ManagedNativeElementTag;
export type CollectionManagedNativeAttributeConstraint = ManagedNativeAttributeConstraint;
export type CollectionManagedNativeElement = ManagedNativeElement;
export type CollectionSettingOption = BlocSettingOption;
export type CollectionSettingControl = BlocSettingControl;
export type CollectionSettingVisibilityValue = BlocSettingVisibilityValue;
export type CollectionSettingVisibilityRule = BlocSettingVisibilityRule;
export type CollectionSettingItem = BlocSettingItem & { readonly deprecation?: CollectionResourceDeprecation };
export type CollectionComponentSettings = readonly CollectionSettingItem[];

interface CollectionBlocRuntime {
    readonly deprecation?: CollectionResourceDeprecation;
    /** A stable namespaced Bloc identifier prefixed by the collection ID. */
    readonly id: string;
    readonly label: CollectionTranslationKey;
    readonly description: CollectionTranslationKey;
    /** Stable ascending position inside the category. */
    readonly order?: number;
    /** Hidden Blocs remain usable by Pages and other Blocs but are omitted from authoring catalogues. */
    readonly catalogue?: "listed" | "hidden";
    readonly uses: readonly string[];
    readonly requires: readonly CollectionCapabilityRequirement[];
    readonly slots: Readonly<Record<string, CollectionSlot>>;
    /** Native element contract for the authored element carrying `cms-bloc`. */
    readonly root: CollectionManagedNativeElement;
    /** Fixed authored markup expanded according to `kind`. */
    readonly markup: string;
    /** Exact browser authority exercised by authored iframe elements. */
    readonly browser?: BlocBrowserCapabilities;
}

interface CollectionComponentRuntime extends CollectionBlocRuntime {
    readonly kind: "component";
    readonly style?: string;
    readonly settings?: CollectionComponentSettings;
    /** Immutable browser artifacts derived and verified when the release is admitted. */
    readonly runtime?: {
        /** Browser runtime contract required by `viewJS`; omitted for style-only artifacts. */
        readonly browserAbi?: CmsBrowserRuntimeAbi;
        readonly styleCSS?: string;
        readonly viewJS?: string;
    };
}

interface CollectionCompositionRuntime extends CollectionBlocRuntime {
    readonly kind: "composition";
}

/** Current catalogue metadata; documents are immutable, independent of fixed markup. */
interface CollectionBlocDocuments {
    readonly category: CollectionTranslationKey;
    readonly subcategory?: CollectionTranslationKey;
    readonly tags?: readonly CollectionTranslationKey[];
    readonly initialDocument: PageDocument;
    readonly presentation?: PageDocument;
    readonly categories?: never;
    readonly examples?: never;
    readonly defaultExample?: never;
}

/** Retained v1 artifact fields. They never substitute for mandatory v2 fields. */
interface CollectionLegacyBlocCatalogue {
    readonly categories: readonly CollectionTranslationKey[];
    readonly examples?: readonly string[];
    readonly defaultExample?: string;
    readonly category?: never;
    readonly subcategory?: never;
    readonly tags?: never;
    readonly initialDocument?: never;
    readonly presentation?: never;
}

type Catalogue = CollectionBlocDocuments | CollectionLegacyBlocCatalogue;
export type CollectionComponent = CollectionComponentRuntime & Catalogue;
export type CollectionComposition = CollectionCompositionRuntime & Catalogue;
export type CollectionBloc = CollectionComponent | CollectionComposition;
