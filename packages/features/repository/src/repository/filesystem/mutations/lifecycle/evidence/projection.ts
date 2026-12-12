import { z } from "zod";
import { join } from "node:path";
import { resourceName, canonicalIJsonBytes } from "@bernouy/ulvia-sources/language/protocol";
import { sha256Digest } from "@bernouy/binary-media";
import type { CollectionRelease } from "repository/collections/interfaces/CollectionRelease";
import { ensureDurableDirectory } from "../../../core/durable";
import { writeImmutableFile } from "../../../core/immutableFiles";
import { assertCoordinate } from "../state";
import type { CollectionCoordinate } from "../state";

const MAX_BYTES = 16 * 1024 * 1024;
const projectionSchema = z
    .object({
        kind: z.literal("collection"),
        protocol: z.enum(["ulvia-collection/v1", "ulvia-collection/v2"]),
        schemaDialect: z.literal("ulvia-schema/v1"),
        publisherId: z.string(),
        collectionId: z.string(),
        version: z.string(),
        name: z.string(),
        locale: z.string(),
        translations: z.record(z.string(), z.record(z.string(), z.string())),
        blocs: z.array(
            z
                .object({
                    id: z.string(),
                    kind: z.enum(["component", "composition"]),
                    markup: z.literal(""),
                    uses: z.array(z.string()),
                    requires: z.array(
                        z.object({ contractId: z.string(), capabilityId: z.string(), versionRange: z.string() }),
                    ),
                    slots: z.record(z.string(), z.object({}).passthrough()),
                    root: z.object({ accepts: z.array(z.string()) }).passthrough(),
                })
                .passthrough(),
        ),
        assets: z.array(
            z
                .object({ id: z.string(), mediaType: z.string(), byteLength: z.number(), digest: z.string() })
                .passthrough(),
        ),
        examples: z.array(z.never()).length(0),
    })
    .passthrough();
export const historyEnvelopeSchema = z.strictObject({
    schema: z.literal("ulvia.collection-publication-history.v1"),
    digest: z.string().regex(/^sha256:[0-9a-f]{64}$/u),
    releaseDigest: z.string().regex(/^sha256:[0-9a-f]{64}$/u),
    release: projectionSchema,
});

/** Compatibility evidence survives erasure; no markup, code, styles, translations or text values survive. */
export async function retainPublicationHistory(root: string, release: CollectionRelease, releaseDigest: string) {
    const projection = {
        ...release,
        name: "history",
        translations: { [release.locale]: {} },
        examples: [],
        blocs: release.blocs.map((bloc) => {
            const value = { ...bloc, markup: "" };
            if (value.kind === "component") {
                delete value.style;
                delete value.runtime;
            }
            delete value.examples;
            delete value.defaultExample;
            delete value.presentation;
            delete value.initialDocument;
            return value;
        }),
        ...(release.texts ? { texts: release.texts.map((text) => ({ ...text, values: {} })) } : {}),
        ...(release.configuration ? { configuration: { schema: release.configuration.schema, defaults: {} } } : {}),
        ...(release.theme
            ? {
                  theme: {
                      ...release.theme,
                      categories: release.theme.categories.map((category) => ({
                          ...category,
                          entries: category.entries
                              .filter((entry) => entry.type !== "font-face")
                              .map((entry) => ({ ...entry, defaults: {} })),
                      })),
                  },
              }
            : {}),
    };
    const bytes = canonicalIJsonBytes({
        schema: "ulvia.collection-publication-history.v1",
        releaseDigest,
        digest: await sha256Digest(canonicalIJsonBytes(projection)),
        release: projection,
    });
    if (bytes.length > MAX_BYTES) {
        throw new Error("Collection publication history exceeds its byte bound");
    }
    const directory = historyDirectory(root, release);
    await ensureDurableDirectory(directory, root);
    await writeImmutableFile(
        join(directory, `${release.version}.json`),
        bytes,
        "Immutable publication history changed",
    );
}

export function historyDirectory(root: string, coordinate: CollectionCoordinate) {
    assertCoordinate(coordinate);
    return join(root, "metadata", "collection-history", coordinate.publisherId, resourceName(coordinate.collectionId));
}
