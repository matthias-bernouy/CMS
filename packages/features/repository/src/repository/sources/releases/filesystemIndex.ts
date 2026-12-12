import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import { opendir, readFile, lstat } from "node:fs/promises";
import { join } from "node:path";
import {
    canonicalizeIJson,
    isResourceId,
    resourceName,
    resourcePublisher,
    parseStrictJson,
} from "@bernouy/ulvia-sources/language/protocol";
import { ensureDurableDirectory } from "repository/repository/filesystem/core/durable";
import { writeImmutableFile } from "repository/repository/filesystem/core/immutableFiles";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";

export async function sourceCoordinates(root: string, sourceId?: string) {
    const result: { id: string; version: string }[] = [];
    const publishers = sourceId ? [resourcePublisher(sourceId)] : await names(join(root, "sources"), true);
    for (const publisher of publishers) {
        const sourceNames = sourceId ? [resourceName(sourceId)] : await names(join(root, "sources", publisher), true);
        for (const name of sourceNames) {
            const id = `${publisher}/${name}`;
            if (!isResourceId(id)) {
                throw new TypeError("Invalid persisted source identity");
            }
            for (const file of await names(join(root, "sources", publisher, name), false)) {
                if (file.endsWith(".json")) {
                    result.push({ id, version: file.slice(0, -5) });
                    if (result.length > 4096) {
                        throw new TypeError("Source catalogue coordinate budget exceeded");
                    }
                }
            }
        }
    }
    return result.sort((a, b) => (`${a.id}\0${a.version}` < `${b.id}\0${b.version}` ? -1 : 1));
}

async function names(path: string, directories: boolean): Promise<string[]> {
    const directory = await opendir(path).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") {
            return null;
        }
        throw error;
    });
    const result: string[] = [];
    if (directory) {
        let count = 0;
        for await (const entry of directory) {
            if (++count > 4096) {
                throw new TypeError("Source catalogue directory budget exceeded");
            }
            if (directories ? entry.isDirectory() : entry.isFile()) {
                result.push(entry.name);
            }
        }
    }
    return result;
}

export async function indexSource(root: string, source: AdmittedSourceRelease): Promise<void> {
    const path = indexPath(root, source.digest);
    await ensureDurableDirectory(join(root, "source-index"), root);
    const bytes = new TextEncoder().encode(
        canonicalizeIJson({ sourceId: source.release.sourceId, version: source.release.version }),
    );
    await writeImmutableFile(path, bytes, "Source digest index is inconsistent");
    await ensureDurableDirectory(join(root, "source-api-index"), root);
    await writeImmutableFile(
        indexPath(root, (await sourceExecutionProjection(source)).api.digest, true),
        bytes,
        "Source API index is inconsistent",
    );
}

export async function sourceDigestCoordinate(root: string, digest: string, api = false) {
    const path = indexPath(root, digest, api);
    const metadata = await lstat(path).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") {
            return null;
        }
        throw error;
    });
    if (!metadata) {
        return null;
    }
    if (!metadata.isFile() || metadata.size > 1024) {
        throw new TypeError("Invalid source digest index");
    }
    const value = parseStrictJson(await readFile(path), 1024, 4) as Record<string, unknown>;
    if (!isResourceId(value.sourceId) || typeof value.version !== "string" || Object.keys(value).length !== 2) {
        throw new TypeError("Invalid source digest coordinate");
    }
    return { sourceId: value.sourceId, version: value.version };
}

function indexPath(root: string, digest: string, api = false): string {
    if (!/^sha256:[a-f0-9]{64}$/u.test(digest)) {
        throw new TypeError("Invalid source digest");
    }
    return join(root, api ? "source-api-index" : "source-index", `${digest.slice(7)}.json`);
}
