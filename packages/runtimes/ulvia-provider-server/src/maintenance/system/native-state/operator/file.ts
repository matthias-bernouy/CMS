import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";

/** Bounded private regular-file read with an inode/content lease; never follows a terminal link or blocks on a FIFO. */
export async function readOperatorFile(path: string) {
    const maximum = 8192;
    if (!isAbsolute(path) || resolve(path) !== path) {
        throw new Error("SYSTEM_SOURCE_STATE_OPERATOR_PATH_INVALID");
    }
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const before = await handle.stat({ bigint: true });
        if (!before.isFile() || (before.mode & 0o077n) !== 0n || before.size < 1n || before.size > BigInt(maximum)) {
            throw new Error("SYSTEM_SOURCE_STATE_OPERATOR_FILE_INVALID");
        }
        const buffer = Buffer.alloc(maximum + 1);
        let offset = 0;
        while (offset < buffer.byteLength) {
            const read = await handle.read(buffer, offset, buffer.byteLength - offset, offset);
            if (!read.bytesRead) {
                break;
            }
            offset += read.bytesRead;
        }
        const after = await handle.stat({ bigint: true });
        const identity = (stat: typeof before) =>
            [stat.dev, stat.ino, stat.mode, stat.size, stat.mtimeNs, stat.ctimeNs].map(String).join(":");
        if (offset > maximum || BigInt(offset) !== before.size || identity(before) !== identity(after)) {
            throw new Error("SYSTEM_SOURCE_STATE_OPERATOR_FILE_CHANGED");
        }
        return Object.freeze({
            text: new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, offset)),
            identity: identity(after),
        });
    } finally {
        await handle.close();
    }
}
