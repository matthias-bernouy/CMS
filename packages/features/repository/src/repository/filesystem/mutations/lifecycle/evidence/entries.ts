import { opendir, readdir } from "node:fs/promises";
import type { Dirent } from "node:fs";

export type EntryBudget = { remaining: number };

/** Ordinary readers retain their existing enumeration; purge evidence uses a shared scan budget. */
export async function collectionEntries(path: string, budget?: EntryBudget): Promise<Dirent[]> {
    if (!budget) {
        return readdir(path, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
            if (error.code === "ENOENT") {
                return [];
            }
            throw error;
        });
    }
    const directory = await opendir(path).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") {
            return null;
        }
        throw error;
    });
    const entries: Dirent[] = [];
    if (directory) {
        for await (const entry of directory) {
            if (--budget.remaining < 0) {
                throw new Error("Collection dependency directory scan exceeds its bound");
            }
            entries.push(entry);
        }
    }
    return entries;
}
export async function collectionDirectories(path: string, budget?: EntryBudget): Promise<string[]> {
    return (await collectionEntries(path, budget))
        .filter((entry) => entry.isDirectory())
        .map(({ name }) => name)
        .sort();
}
