import type { RenderingResourceReads } from "@bernouy/content/rendering";
import { collectionExampleDocument, collectionDocumentWithDefaults } from "../../core/validation/examples/document";
import type { CollectionStore } from "repository/collections/installations/core/CollectionStore";
import {
    type CollectionComponentSettings,
    type CollectionSettingControl,
    type CollectionSettingItem,
} from "repository/collections/interfaces/CollectionBloc";
import { type CollectionRelease } from "repository/collections/interfaces/CollectionRelease";
import { documentRequirements } from "repository/collections/core/admission/documentRequirements";
import { resolveCollectionTranslation } from "repository/collections/core/texts/translationCatalogue";
import {
    type BlocRecord,
    type ContentRepository,
    createBlocUsageResolver,
    projectBlocList,
    validateBlocWrite,
} from "@bernouy/content";
import { createInstalledSnapshotReader } from "./installedSnapshot";
import { createCollectionThemeComposer } from "./themeCache";
import { composeCollectionThemes } from "./theme";
import { projectCollectionTextSource } from "./texts";

type ContentRepositoryMethod = {
    [Key in keyof ContentRepository]-?: NonNullable<ContentRepository[Key]> extends (...args: never[]) => unknown
        ? Key
        : never;
}[keyof ContentRepository];

type ContentRepositoryMethodPolicy = "delegate" | "guard-bloc" | "override";

const CMS_REPOSITORY_METHOD_POLICY = {
    getTextContributions: "override",
    getTextContributionsRevision: "override",
    getPageRequirements: "override",
    getSiteBlocGroups: "delegate",
    updateSiteBlocGroup: "delegate",
    createSiteBlocGroup: "delegate",
    createBloc: "guard-bloc",
    replaceBloc: "guard-bloc",
    getBlocRecord: "override",
    getBlocRecords: "override",
    createSiteBloc: "guard-bloc",
    saveSiteBlocDraft: "guard-bloc",
    publishSiteBloc: "guard-bloc",
    archiveSiteBloc: "guard-bloc",
    restoreSiteBloc: "guard-bloc",
    deleteSiteBloc: "guard-bloc",
    withContentReferenceWrite: "delegate",
    withSiteBlocPublicationLock: "delegate",
    getBlocsList: "override",
    getBlocViewJS: "override",
    getBlocViewsJS: "override",
    getSiteBlocsRevision: "delegate",
    getBlocSource: "override",
    getPage: "delegate",
    getPageById: "delegate",
    getPagesByIds: "delegate",
    getAllPages: "delegate",
    scanPages: "delegate",
    scanPagesByContentReference: "delegate",
    getPublishedPage: "delegate",
    getPublishedPageById: "delegate",
    getPublishedPagesByIds: "delegate",
    getPublishedPages: "delegate",
    getPageRoute: "delegate",
    getPageRoutes: "delegate",
    insertPage: "delegate",
    updatePage: "delegate",
    deletePage: "delegate",
    setPagePaths: "delegate",
    deletePageWithAlternative: "delegate",
    getLinks: "delegate",
    getPagesMetadata: "delegate",
    getTagCounts: "delegate",
    getSystem: "override",
    getSystemRevision: "delegate",
    updateSystem: "override",
} as const satisfies Record<ContentRepositoryMethod, ContentRepositoryMethodPolicy>;

/** Installed resources are projected from their immutable release, never copied into editable bloc storage. */
export function withInstalledCollections(
    repository: ContentRepository,
    store: CollectionStore,
    siteId: string,
): ContentRepository {
    type InstalledState = {
        revision: number;
        collections: Awaited<ReturnType<CollectionStore["snapshot"]>>["collections"];
        records: BlocRecord[];
        byTag: Map<string, BlocRecord>;
    };
    let cache: InstalledState | undefined;
    let pending: Promise<InstalledState> | undefined;
    const installedSnapshot = createInstalledSnapshotReader(store, siteId);
    const resourceOwner = {};
    const installedState = (reads?: RenderingResourceReads): Promise<InstalledState> =>
        reads ? reads.resource(resourceOwner, "installed", loadCurrentInstalledState) : loadCurrentInstalledState();
    const loadCurrentInstalledState = async (): Promise<InstalledState> => {
        const revision = await store.revision(siteId);
        if (cache?.revision === revision) {
            return cache;
        }
        if (pending) {
            const loaded = await pending;
            if (loaded.revision === revision) {
                return loaded;
            }
        }
        pending = loadInstalledState();
        try {
            cache = await pending;
            return cache;
        } finally {
            pending = undefined;
        }
    };
    const loadInstalledState = async (): Promise<InstalledState> => {
        const snapshot = await installedSnapshot();
        const collections = await Promise.all(
            snapshot.collections.map(async ({ collectionId, release }) =>
                Promise.all(
                    release.blocs.map(async (bloc) => {
                        const artifact = validateBlocWrite({
                            id: bloc.id,
                            name: resolveCollectionTranslation(release, bloc.label),
                            ...(bloc.category
                                ? {
                                      taxonomy: {
                                          source: collectionId,
                                          category: bloc.category,
                                          ...(bloc.subcategory ? { subcategory: bloc.subcategory } : {}),
                                          ...(bloc.tags ? { tags: [...bloc.tags] } : {}),
                                      },
                                  }
                                : {}),
                            group: resolveCollectionTranslation(release, (bloc.category ?? bloc.categories?.[0])!),
                            ...(bloc.category || bloc.categories
                                ? {
                                      categories: [
                                          ...new Set(
                                              (bloc.category
                                                  ? [bloc.category, ...(bloc.subcategory ? [bloc.subcategory] : [])]
                                                  : bloc.categories!
                                              ).map((key) => resolveCollectionTranslation(release, key)),
                                          ),
                                      ],
                                  }
                                : {}),
                            ...(bloc.initialDocument
                                ? {
                                      initialDocument: collectionDocumentWithDefaults(
                                          release,
                                          bloc.initialDocument,
                                          snapshot.collections.map((item) => item.release),
                                      ),
                                  }
                                : {}),
                            ...(bloc.defaultExample
                                ? {
                                      initialDocument: collectionExampleDocument(
                                          release,
                                          bloc.defaultExample,
                                          snapshot.collections.map((item) => item.release),
                                      ),
                                  }
                                : {}),
                            ...(bloc.order === undefined ? {} : { catalogueOrder: bloc.order }),
                            description: bloc.description
                                ? resolveCollectionTranslation(release, bloc.description)
                                : "",
                            ownership: { kind: "code-managed" },
                            uses: bloc.uses,
                            viewJS: bloc.kind === "component" ? (bloc.runtime?.viewJS ?? "") : "",
                            catalogue: bloc.catalogue,
                            root: bloc.root,
                            kind: bloc.kind,
                            markupHTML: bloc.markup,
                            ...(bloc.browser === undefined ? {} : { browser: bloc.browser }),
                            ...(bloc.kind === "component" && bloc.runtime?.styleCSS
                                ? {
                                      styleCSS: bloc.runtime.styleCSS,
                                      styleCollectionId: collectionId,
                                  }
                                : {}),
                            slots: bloc.slots,
                            ...(bloc.kind === "component" && bloc.settings
                                ? { settings: localizeSettings(release, bloc.settings) }
                                : {}),
                        });
                        return {
                            tag: bloc.id,
                            contributionId: collectionId,
                            ownership: { kind: "code-managed" as const },
                            artifact,
                        };
                    }),
                ),
            ),
        );
        const records = collections.flat();
        return {
            revision: snapshot.revision,
            collections: snapshot.collections,
            records,
            byTag: new Map(records.map((record) => [record.tag, record])),
        };
    };
    const records = async () => {
        const [local, resources] = await Promise.all([repository.getBlocRecords(), installedState()]);
        if (resources.records.some(({ tag }) => local.some((record) => record.tag === tag))) {
            throw new Error("Installed collection collides with a local bloc tag");
        }
        return [...local, ...structuredClone(resources.records)];
    };
    const read = async (tag: string) => {
        const resource = (await installedState()).byTag.get(tag);
        return resource ? structuredClone(resource) : repository.getBlocRecord(tag);
    };
    const releases = async () => (await installedState()).collections.map((item) => item.release);
    const composeTheme = createCollectionThemeComposer();
    const localRenderingBlocs = (reads?: RenderingResourceReads) => {
        const load = () => repository.getBlocsList({ includeHidden: true, projection: "rendering" }, reads);
        return reads
            ? reads.resource(resourceOwner, "local-rendering", load).then((value) => structuredClone(value))
            : load();
    };
    const overrides: Partial<ContentRepository> = {
        getSystem: async (reads) => {
            const [system, installed] = await Promise.all([repository.getSystem(reads), installedState(reads)]);
            return {
                ...system,
                theme: composeTheme(
                    system.theme,
                    installed.revision,
                    installed.collections.map(({ release }) => release),
                ),
            };
        },
        updateSystem: async (patch, expectedRevision) =>
            repository.updateSystem(
                patch.theme ? { ...patch, theme: composeCollectionThemes(patch.theme, await releases()) } : patch,
                expectedRevision,
            ),
        getTextContributionsRevision: async (reads) =>
            reads ? (await installedState(reads)).revision : store.revision(siteId),
        getTextContributions: async (reads) => {
            const snapshot = reads ? await installedState(reads) : await installedSnapshot();
            return {
                revision: snapshot.revision,
                texts: snapshot.collections.map(({ release, textOverrides }) =>
                    projectCollectionTextSource({ collection: release, overrides: textOverrides }),
                ),
            };
        },
        getPageRequirements: async (page, reads) => {
            const [local, installed] = await Promise.all([localRenderingBlocs(reads), installedState(reads)]);
            const resources = installed.records.map(({ artifact }) => ({
                id: artifact!.id,
                markupHTML: artifact!.markupHTML,
                uses: artifact!.uses,
            }));
            const uses = await createBlocUsageResolver([...local, ...resources], {
                getBlocViewJS: async (tag) => {
                    const record = installed.byTag.get(tag);
                    return record ? record.artifact?.viewJS || null : repository.getBlocViewJS(tag);
                },
            })(page.content);
            return documentRequirements(
                installed.collections.map(({ release }) => release),
                { uses, requires: [] },
            );
        },
        getBlocRecords: records,
        getBlocRecord: read,
        getBlocsList: async (options, reads) => {
            const shared =
                options?.includeHidden === true &&
                options.projection === "rendering" &&
                Object.keys(options).every((key) => key === "includeHidden" || key === "projection");
            const [local, installed] = await Promise.all([
                shared ? localRenderingBlocs(reads) : repository.getBlocsList(options, reads),
                installedState(reads),
            ]);
            const resources = projectBlocList(installed.records, options);
            return [...local, ...resources];
        },
        getBlocViewJS: async (tag) => {
            const record = (await installedState()).byTag.get(tag);
            return record ? record.artifact?.viewJS || null : repository.getBlocViewJS(tag);
        },
        getBlocViewsJS: async (tags) => {
            const uniqueTags = [...new Set(tags)];
            const installed = await installedState();
            const localTags = uniqueTags.filter((tag) => !installed.byTag.has(tag));
            const local = localTags.length ? await repository.getBlocViewsJS(localTags) : {};
            return Object.fromEntries(
                uniqueTags.map((tag) => [tag, installed.byTag.get(tag)?.artifact?.viewJS || local[tag] || null]),
            );
        },
        getBlocSource: async (tag) => ((await installedState()).byTag.has(tag) ? null : repository.getBlocSource(tag)),
    };
    return new Proxy(repository, {
        get(target, key) {
            const policy = CMS_REPOSITORY_METHOD_POLICY[key as ContentRepositoryMethod];
            if (policy === "override") {
                const override = overrides[key as keyof ContentRepository];
                if (typeof override !== "function") {
                    throw new Error(`Missing installed collection override: ${String(key)}`);
                }
                return override;
            }
            const value = Reflect.get(target, key);
            if (typeof value !== "function") {
                return value;
            }
            if (!policy) {
                throw new Error(`Unclassified ContentRepository method: ${String(key)}`);
            }
            if (policy === "delegate") {
                return value.bind(target);
            }
            return async (...args: unknown[]) => {
                const first = args[0] as { id?: string; tag?: string } | string;
                const tag = typeof first === "string" ? first : (first.tag ?? first.id);
                if (tag && (await installedState()).byTag.has(tag)) {
                    throw Object.assign(new Error("Installed collection blocs are immutable"), { status: 409 });
                }
                return value.apply(target, args);
            };
        },
    });
}

function localizeSettings(
    release: CollectionRelease,
    settings: CollectionComponentSettings,
): CollectionComponentSettings {
    return settings.map(
        ({ deprecation: _deprecation, ...setting }) =>
            ({
                ...setting,
                label: resolveCollectionTranslation(release, setting.label),
                ...(setting.group ? { group: resolveCollectionTranslation(release, setting.group) } : {}),
                ...(setting.help ? { help: resolveCollectionTranslation(release, setting.help) } : {}),
                control: localizeControl(release, setting.control),
            }) as CollectionSettingItem,
    );
}

function localizeControl(release: CollectionRelease, control: CollectionSettingControl): CollectionSettingControl {
    if (control.kind === "text") {
        return {
            ...control,
            ...(control.placeholder ? { placeholder: resolveCollectionTranslation(release, control.placeholder) } : {}),
        };
    }
    if (control.kind === "number" || control.kind === "range") {
        return {
            ...control,
            ...(control.suffix ? { suffix: resolveCollectionTranslation(release, control.suffix) } : {}),
        };
    }
    if (control.kind === "select" || control.kind === "segmented") {
        return {
            ...control,
            options: control.options.map((option) => ({
                ...option,
                label: resolveCollectionTranslation(release, option.label),
            })),
        };
    }
    if (control.kind === "color" && control.tokens) {
        return {
            ...control,
            tokens: control.tokens.map((option) => ({
                ...option,
                label: resolveCollectionTranslation(release, option.label),
            })),
        };
    }
    return control;
}
