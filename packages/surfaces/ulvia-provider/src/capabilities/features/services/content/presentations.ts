import { exampleLocale } from "./examples";
import { ContentCapabilityError } from "@bernouy/content/feature";
import type { ContentContributions } from "@bernouy/content/feature";
import { resolveCollectionTranslation } from "@bernouy/repository/collections";
import { collectionDocumentPath } from "@bernouy/repository/collections/rendering";
import type { CmsContentDependencies } from "../../../../ports/index";

export function collectionPresentations(
    dependencies: CmsContentDependencies,
): Pick<ContentContributions, "getPresentation" | "blocCatalogue"> {
    return {
        getPresentation: async (input) => {
            const locale = exampleLocale(input.locale ?? "en");
            const installed = await dependencies.collections.readInstalled("default", input.collectionId);
            const bloc = installed?.collection.release.blocs.find(({ id }) => id === input.blocId);
            if (!installed || !bloc?.presentation) {
                throw new ContentCapabilityError("NOT_FOUND");
            }
            return {
                collectionId: input.collectionId,
                blocId: bloc.id,
                releaseDigest: installed.collection.digest,
                revision: installed.revision,
                document: structuredClone(bloc.presentation),
                renderPath: collectionDocumentPath(
                    input.collectionId,
                    input.locale === undefined ? installed.collection.release.locale : locale,
                    input.themeMode ?? "light",
                    "presentations",
                    bloc.id,
                ),
            };
        },
        blocCatalogue: async (input) => {
            const locale = exampleLocale(input.locale);
            const installed = await dependencies.collections.readInstalled("default", input.collectionId);
            if (!installed) {
                throw new ContentCapabilityError("NOT_FOUND");
            }
            const { release } = installed.collection;
            const translate = (key: string) => ({
                key,
                label: resolveCollectionTranslation(release, key, locale),
            });
            const blocs = release.blocs.filter((bloc) => bloc.catalogue !== "hidden");
            const offset = input.offset ?? 0;
            const limit = input.limit ?? 50;
            return {
                collectionId: input.collectionId,
                revision: installed.revision,
                total: blocs.length,
                offset,
                limit,
                items: blocs.slice(offset, offset + limit).map((bloc) => ({
                    id: bloc.id,
                    kind: bloc.kind,
                    label: resolveCollectionTranslation(release, bloc.label, locale),
                    description: resolveCollectionTranslation(release, bloc.description, locale),
                    category: translate((bloc.category ?? bloc.categories?.[0])!),
                    ...(bloc.subcategory ? { subcategory: translate(bloc.subcategory) } : {}),
                    tags: (bloc.tags ?? []).map(translate),
                    hasPresentation: Boolean(bloc.presentation),
                })),
            };
        },
    };
}
