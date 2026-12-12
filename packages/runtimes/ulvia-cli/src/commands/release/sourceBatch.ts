import type { AdmittedSourceRelease, SourceReleaseReader } from "@bernouy/ulvia-sources";
import { readOptionalJsonSourceRecord } from "@bernouy/repository/repository/authoring/build";
import { join } from "node:path";
import type { ResourceSource } from "./discovery";
import { prepareSourceResource } from "./source";

/** Resolve authored parent pins before admission, independent of directory traversal order. */
export async function prepareSourceBatch(
    inputs: readonly ResourceSource[],
    base: SourceReleaseReader,
    compiled: readonly AdmittedSourceRelease[],
): Promise<readonly AdmittedSourceRelease[]> {
    const directories = new Map<string, string>();
    for (const { directory } of inputs.filter((input) => input.kind === "source")) {
        const definition = await readOptionalJsonSourceRecord(join(directory, "definition.json"), directory);
        if (
            !definition ||
            typeof definition.value.sourceId !== "string" ||
            typeof definition.value.version !== "string"
        ) {
            throw new TypeError("Source batch requires explicit sourceId and version");
        }
        const key = `${definition.value.sourceId}@${definition.value.version}`;
        if (directories.has(key)) {
            throw new TypeError(`Duplicate Source release coordinate: ${key}`);
        }
        directories.set(key, directory);
    }
    const prepared = new Map(
        compiled.map((source) => [`${source.release.sourceId}@${source.release.version}`, source]),
    );
    for (const key of prepared.keys()) {
        if (directories.has(key)) {
            throw new TypeError(`Duplicate Source release coordinate: ${key}`);
        }
    }
    const active = new Set<string>();
    const reader: SourceReleaseReader = {
        async get(id, version) {
            const key = `${id}@${version}`;
            if (prepared.has(key)) {
                return prepared.get(key)!;
            }
            const directory = directories.get(key);
            if (!directory) {
                return base.get(id, version);
            }
            if (active.has(key) || active.size >= 24) {
                throw new TypeError("Source parent cycle or depth limit");
            }
            active.add(key);
            try {
                const { admission } = await prepareSourceResource(directory, reader);
                prepared.set(key, admission);
                return admission;
            } finally {
                active.delete(key);
            }
        },
    };
    for (const key of directories.keys()) {
        const split = key.lastIndexOf("@");
        await reader.get(key.slice(0, split), key.slice(split + 1));
    }
    return [...prepared.values()];
}
