import { admitSourceRelease, verifyStoredSourceReleaseJson } from "@bernouy/ulvia-sources";
import type { SourceReleaseReader } from "@bernouy/ulvia-sources";
import { canonicalizeIJson, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import { createHash } from "node:crypto";
import { basename } from "node:path";
import { resourceName } from "@bernouy/ulvia-sources/language/protocol";
import { readSourceFile } from "./sourceFiles";

/** Validate every declaration before reading its bounded, non-symbolic assets. */
export async function prepareSourceResource(directory: string, reader: SourceReleaseReader) {
    const value = parseStrictJson(
        await readSourceFile(directory, "definition.json", 8 * 1024 * 1024),
        8 * 1024 * 1024,
        64,
    );
    const canonicalJson = canonicalizeIJson(value);
    const description = await verifyStoredSourceReleaseJson(
        canonicalJson,
        `sha256:${createHash("sha256").update(canonicalJson).digest("hex")}`,
        reader,
    );
    if (basename(directory) !== resourceName(description.release.sourceId)) {
        throw new TypeError("Source folder must match its sourceId");
    }
    const definitions = [
        ...(description.release.documentation ?? []).map((asset) => ({ ...asset, id: `docs/${asset.path}` })),
        ...(description.release.fixtureAssets ?? []),
    ];
    const assets = [];
    for (const asset of definitions) {
        const path = asset.id.startsWith("docs/") ? asset.id : `fixtures/${asset.id}`;
        assets.push({ id: asset.id, bytes: await readSourceFile(directory, path, asset.byteLength, true) });
    }
    return { kind: "source" as const, admission: await admitSourceRelease(value, reader, assets) };
}
