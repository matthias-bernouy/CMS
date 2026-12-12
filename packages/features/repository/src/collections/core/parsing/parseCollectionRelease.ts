import { resourcePublisher } from "@bernouy/ulvia-sources/language/protocol";
import { validateCollectionLifecycles } from "../validation/lifecycle/validate";
import { canonicalIJsonBytes, deepFreeze, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import { satisfiesVersionRange } from "@bernouy/ulvia-sources/language/compatibility";
import type { CollectionRelease } from "../../interfaces/CollectionRelease";
import { CollectionValidationError, invalid, translateCollectionError } from "../errors";
import {
    DEFAULT_COLLECTION_LIMITS,
    normalizeCollectionLimits,
    type CollectionLimits,
} from "repository/collections/core/limits";
import { identifier, keys, record, string } from "../values";
import { collectionThemeTokenId, parseCollectionNamespace } from "../namespace";
import { isThemeToken, parseCollectionTheme } from "./theme";
import { parseCollectionTexts } from "../texts/parseCollectionTexts";
import { parseAssets } from "./assets";
import { parseBlocs } from "./blocs/parseBlocs";
import { validateBlocs } from "./blocs/validateBlocs";
import { parseConfiguration } from "./configuration";
import { validateCollectionTextReferences } from "../validation/markup/texts";
import { parseCollectionTranslations } from "../texts/translationCatalogue";
import { validateCollectionTranslationReferences } from "../texts/translationReferences";
import {
    parseCollectionDependencies,
    parseCollectionExports,
    validateCollectionExports,
} from "repository/collections/core/parsing/requirements";
import { validateCollectionAssetReferences } from "../validation/markup/assets";
import { parseCollectionExamples } from "../validation/examples/parse";
import { validateCollectionExamples } from "../validation/examples/validate";
import { parseCollectionStates } from "./states";
import { validateCollectionStateBindings } from "repository/collections/core/validation/markup/state/index";
import { validateBlocStyles } from "../validation/styles/validate";
import { parseCollectionBootstraps } from "../validation/bootstraps/parse";

export function parseCollectionRelease(
    value: unknown,
    options: Readonly<CollectionLimits> = DEFAULT_COLLECTION_LIMITS,
): CollectionRelease {
    const limits = normalizeCollectionLimits(options);
    try {
        assertSize(value, limits);
        const source = record(structuredClone(value), "$");
        keys(
            source,
            [
                "kind",
                "protocol",
                "schemaDialect",
                "collectionId",
                "publisherId",
                "version",
                "name",
                "description",
                "locale",
                "translations",
                "exports",
                "dependencies",
                "configuration",
                "texts",
                "theme",
                "assets",
                "blocs",
                "states",
                "examples",
                "bootstraps",
            ],
            "$",
        );
        for (const [key, expected] of Object.entries({
            kind: "collection",
            schemaDialect: "ulvia-schema/v1",
        })) {
            if (source[key] !== expected) {
                invalid(`must be ${expected}`, `$.${key}`);
            }
        }
        if (source.protocol !== "ulvia-collection/v1" && source.protocol !== "ulvia-collection/v2") {
            invalid("unsupported collection protocol", "$.protocol");
        }
        const collectionId = parseCollectionNamespace(source.collectionId, "$.collectionId");
        if (resourcePublisher(collectionId) !== source.publisherId) {
            invalid("resource namespace must match publisherId", "$.publisherId");
        }
        const version = parseVersion(source.version);
        const locale = parseLocale(source.locale);
        const translations = parseCollectionTranslations(source.translations, locale);
        const texts = source.texts === undefined ? undefined : parseTexts(source.texts, locale, limits);
        const assets = parseAssets(source.assets === undefined ? [] : source.assets, limits);
        const states = parseCollectionStates(source.states, collectionId, limits);
        const dependencies =
            source.dependencies === undefined
                ? undefined
                : parseCollectionDependencies(source.dependencies, collectionId, limits);
        const theme =
            source.theme === undefined
                ? undefined
                : parseCollectionTheme(source.theme, collectionId, limits, dependencies ?? []);
        for (const face of theme?.categories.flatMap((category) =>
            category.entries.filter((entry) => entry.type === "font-face"),
        ) ?? []) {
            const asset = assets.find((candidate) => candidate.id === face.asset);
            if (!asset || asset.mediaType !== "font/woff2") {
                invalid("font-face must reference a local WOFF2 asset", `$.theme.font-face.${face.id}.asset`);
            }
        }
        const blocs = parseBlocs(source.blocs === undefined ? [] : source.blocs, collectionId, limits, source.protocol);
        const importedBlocs = new Set(
            dependencies?.flatMap((dependency) => dependency.imports.blocs.map(({ id }) => id)) ?? [],
        );
        validateBlocs(blocs, new Set(assets.map((asset) => asset.id)), limits, importedBlocs);
        validateBlocStyles(blocs, {
            importedBlocs,
            themeVariables: new Set([
                ...(theme?.categories.flatMap((category) =>
                    category.entries
                        .filter(isThemeToken)
                        .map((token) => collectionThemeTokenId(collectionId, token.id)),
                ) ?? []),
                ...(dependencies?.flatMap((dependency) =>
                    dependency.imports.themeTokens.map(({ id }) => collectionThemeTokenId(dependency.collectionId, id)),
                ) ?? []),
            ]),
        });
        validateCollectionTextReferences(
            blocs,
            collectionId,
            new Set(texts?.map((text) => text.id) ?? []),
            new Map(
                (dependencies ?? []).map((dependency) => [
                    dependency.collectionId,
                    new Set(dependency.imports.texts?.map(({ id }) => id) ?? []),
                ]),
            ),
        );
        validateCollectionAssetReferences(
            blocs,
            collectionId,
            new Map(assets.map((asset) => [asset.id, asset])),
            new Map(
                (dependencies ?? []).map((dependency) => [
                    dependency.collectionId,
                    new Set(dependency.imports.assets?.map(({ id }) => id) ?? []),
                ]),
            ),
        );
        const exports =
            source.exports === undefined ? undefined : parseCollectionExports(source.exports, collectionId, limits);
        if (exports) {
            validateCollectionExports(
                exports,
                new Set(blocs.map((bloc) => bloc.id)),
                new Set(
                    theme?.categories.flatMap((category) =>
                        category.entries.filter(isThemeToken).map((token) => token.id),
                    ) ?? [],
                ),
                new Set(texts?.map((text) => text.id) ?? []),
                new Set(assets.map((asset) => asset.id)),
                new Set(states.map((state) => state.id)),
            );
        }
        const release: CollectionRelease = {
            kind: "collection",
            protocol: source.protocol as CollectionRelease["protocol"],
            schemaDialect: "ulvia-schema/v1",
            collectionId,
            publisherId: identifier(source.publisherId, "$.publisherId"),
            version,
            name: string(source.name, 128, "$.name"),
            ...(source.description === undefined
                ? {}
                : { description: string(source.description, 4096, "$.description") }),
            locale,
            translations,
            ...(exports === undefined ? {} : { exports }),
            ...(dependencies === undefined ? {} : { dependencies }),
            ...(texts === undefined ? {} : { texts }),
            ...(theme === undefined ? {} : { theme }),
            ...(source.configuration === undefined
                ? {}
                : { configuration: parseConfiguration(source.configuration, "$.configuration", limits) }),
            assets,
            ...(states.length ? { states } : {}),
            blocs,
            examples: parseCollectionExamples(source.examples ?? [], limits, source.protocol),
            ...(source.bootstraps === undefined
                ? {}
                : { bootstraps: parseCollectionBootstraps(source.bootstraps, collectionId, limits) }),
        };
        const exampleIds = new Set(release.examples?.map(({ id }) => id));
        for (const recipe of release.bootstraps ?? []) {
            for (const page of recipe.pages) {
                if (!exampleIds.has(page.exampleId)) {
                    invalid(
                        "must reference a local admitted example",
                        `$.bootstraps.${recipe.id}.pages.${page.id}.exampleId`,
                    );
                }
            }
        }
        validateCollectionLifecycles(release);
        validateCollectionExamples(release, limits);
        validateCollectionStateBindings(release);
        validateCollectionTranslationReferences(release);
        assertSize(release, limits);
        return deepFreeze(release);
    } catch (error) {
        return translateCollectionError(error);
    }
}

export function parseCollectionReleaseJson(
    input: string | Uint8Array,
    options: Readonly<CollectionLimits> = DEFAULT_COLLECTION_LIMITS,
): CollectionRelease {
    const limits = normalizeCollectionLimits(options);
    try {
        return parseCollectionRelease(parseStrictJson(input, limits.maxDocumentBytes, limits.maxJsonDepth), limits);
    } catch (error) {
        return translateCollectionError(error);
    }
}

function assertSize(value: unknown, limits: Readonly<CollectionLimits>): void {
    if (canonicalIJsonBytes(value, limits.maxJsonDepth).byteLength > limits.maxDocumentBytes) {
        throw new CollectionValidationError("body_limit_exceeded", "collection exceeds document byte limit");
    }
}

function parseLocale(value: unknown): string {
    const locale = string(value, 64, "$.locale");
    try {
        return Intl.getCanonicalLocales(locale)[0]!;
    } catch {
        return invalid("must be a BCP 47 locale", "$.locale");
    }
}

function parseVersion(value: unknown): string {
    const version = string(value, 128, "$.version");
    try {
        if (satisfiesVersionRange(version, version)) {
            return version;
        }
    } catch {
        // Report release identity errors at the release field, not at an internal range helper.
    }
    return invalid("must be an exact canonical SemVer", "$.version");
}

function parseTexts(value: unknown, locale: string, limits: Readonly<CollectionLimits>) {
    try {
        return parseCollectionTexts(value, locale, limits.maxTexts);
    } catch (error) {
        throw new CollectionValidationError(
            "invalid_collection",
            error instanceof Error ? error.message : "Invalid texts",
            "$.texts",
        );
    }
}
