import { readdir, lstat } from "node:fs/promises";
import { join } from "node:path";

export class SourceTreeValidationError extends Error {}

const MAX_TREE_DEPTH = 16;
const MAX_JSON_FILES = 16_384;
const MAX_SOURCE_FILES = 16_384;

export type SourceFile = Readonly<{
    absolutePath: string;
    relativePath: string;
}>;

export async function scanFileSourceTree(
    root: string,
    excludedRootFiles: ReadonlySet<string> = new Set(),
): Promise<SourceFile[]> {
    const files: SourceFile[] = [];
    await visitFileTree(root, root, 0, files, excludedRootFiles).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") {
            throw error;
        }
    });
    return files.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
}

export async function scanJsonSourceTree(
    root: string,
    excludedRootFiles: ReadonlySet<string> = new Set(),
): Promise<SourceFile[]> {
    const files: SourceFile[] = [];
    await visitJsonTree(root, root, 0, excludedRootFiles, files);
    return files.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
}

async function visitFileTree(
    root: string,
    directory: string,
    depth: number,
    files: SourceFile[],
    excludedRootFiles: ReadonlySet<string>,
): Promise<void> {
    if (depth > MAX_TREE_DEPTH) {
        throw new SourceTreeValidationError(`Source tree must not exceed ${MAX_TREE_DEPTH} directory levels`);
    }
    for (const entry of await readSourceEntries(directory)) {
        const absolutePath = join(directory, entry.name);
        const relativePath = absolutePath.slice(root.length + 1).replaceAll("\\", "/");
        if (entry.isDirectory()) {
            await visitFileTree(root, absolutePath, depth + 1, files, excludedRootFiles);
        } else if (entry.isFile()) {
            if (entry.name !== ".gitkeep" && !(depth === 0 && excludedRootFiles.has(entry.name))) {
                files.push({ absolutePath, relativePath });
            }
        } else {
            throw new SourceTreeValidationError(`Unsupported entry in source tree: ${relativePath}`);
        }
        if (files.length > MAX_SOURCE_FILES) {
            throw new SourceTreeValidationError(`Source tree must contain at most ${MAX_SOURCE_FILES} files`);
        }
    }
}

export async function readSourceEntries(directory: string) {
    if (!(await lstat(directory)).isDirectory()) {
        throw new SourceTreeValidationError("Source trees require directories without symbolic links");
    }
    return (await readdir(directory, { withFileTypes: true })).sort((left, right) =>
        left.name.localeCompare(right.name),
    );
}

async function visitJsonTree(
    root: string,
    directory: string,
    depth: number,
    excludedRootFiles: ReadonlySet<string>,
    files: SourceFile[],
): Promise<void> {
    if (depth > MAX_TREE_DEPTH) {
        throw new SourceTreeValidationError(`JSON source tree must not exceed ${MAX_TREE_DEPTH} directory levels`);
    }
    for (const entry of await readSourceEntries(directory)) {
        const absolutePath = join(directory, entry.name);
        const relativePath = absolutePath.slice(root.length + 1).replaceAll("\\", "/");
        if (entry.isDirectory()) {
            await visitJsonTree(root, absolutePath, depth + 1, excludedRootFiles, files);
            continue;
        }
        if (!entry.isFile() || !entry.name.endsWith(".json")) {
            throw new SourceTreeValidationError(`Unsupported entry in JSON source tree: ${relativePath}`);
        }
        if (depth === 0 && excludedRootFiles.has(entry.name)) {
            continue;
        }
        files.push({ absolutePath, relativePath });
        if (files.length > MAX_JSON_FILES) {
            throw new SourceTreeValidationError(`JSON source tree must contain at most ${MAX_JSON_FILES} files`);
        }
    }
}
