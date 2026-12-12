import { admitSourceRelease, inspectSourceRelease } from "@bernouy/ulvia-sources";
import type { SourceReleaseReader } from "@bernouy/ulvia-sources";
import { canonicalizeIJson, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import { compileCapabilitySource } from "./fragments";
import { readSourceFile } from "./files";
import { lstat } from "node:fs/promises";
import { join } from "node:path";

/** Prepare authored fragments or a complete SDK export through the same native admission. */
export async function prepareSourceBundle(directory: string, reader: SourceReleaseReader) {
    const definition = parseStrictJson(
        await readSourceFile(directory, "definition.json", 8 * 1024 * 1024),
        8 * 1024 * 1024,
        64,
    ) as Record<string, unknown>;
    if (Object.hasOwn(definition, "capabilities")) {
        for (const tree of ["capabilities", "mocks"]) {
            const info = await lstat(join(directory, tree)).catch((error: NodeJS.ErrnoException) => {
                if (error.code === "ENOENT") {
                    return null;
                }
                throw error;
            });
            if (info) {
                throw new Error("Complete Source definitions cannot also declare capability or mock fragments");
            }
        }
    }
    const value = Object.hasOwn(definition, "capabilities")
        ? definition
        : parseStrictJson(await compileCapabilitySource(directory), 8 * 1024 * 1024, 64);
    const description = await inspectSourceRelease(value, reader);
    const canonicalJson = canonicalizeIJson(description);
    const definitions = [
        ...(description.documentation ?? []).map((asset) => ({ ...asset, id: `docs/${asset.path}` })),
        ...(description.fixtureAssets ?? []),
    ];
    const assets = [];
    for (const asset of definitions) {
        const path = asset.id.startsWith("docs/") ? asset.id : `fixtures/${asset.id}`;
        assets.push({ id: asset.id, bytes: await readSourceFile(directory, path, asset.byteLength, true) });
    }
    return { sourceJson: canonicalJson, admission: await admitSourceRelease(value, reader, assets) };
}
