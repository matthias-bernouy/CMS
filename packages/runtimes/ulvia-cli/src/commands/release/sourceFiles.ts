import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { join } from "node:path";

/** Validate every owned path component, then read a bounded regular file without following a terminal link. */
export async function readSourceFile(root: string, relative: string, maximumBytes: number, exact = false) {
    const segments = relative.split("/");
    if (segments.some((part) => !part || part === "." || part === ".." || part.includes("\\"))) {
        throw new TypeError("Source file path must stay inside its source directory");
    }
    let directory = root;
    for (const segment of ["", ...segments.slice(0, -1)]) {
        directory = segment ? join(directory, segment) : directory;
        if (!(await lstat(directory)).isDirectory()) {
            throw new TypeError("Source file parents must be directories without symbolic links");
        }
    }
    const path = join(directory, segments.at(-1)!);
    const entry = await lstat(path);
    if (!entry.isFile()) {
        throw new TypeError("Source file must be regular without symbolic links");
    }
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const info = await handle.stat();
        if (
            !info.isFile() ||
            info.dev !== entry.dev ||
            info.ino !== entry.ino ||
            info.size > maximumBytes ||
            (exact && info.size !== maximumBytes)
        ) {
            throw new TypeError("Source file must be regular and within its declared byte bound");
        }
        const bytes = Buffer.alloc(info.size + 1);
        let length = 0;
        while (length < bytes.byteLength) {
            const { bytesRead } = await handle.read(bytes, length, bytes.byteLength - length, length);
            if (!bytesRead) {
                break;
            }
            length += bytesRead;
        }
        if (length !== info.size) {
            throw new TypeError("Source file changed or exceeds its declared byte bound");
        }
        return bytes.subarray(0, length);
    } finally {
        await handle.close();
    }
}
