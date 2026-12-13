import { Readable, Writable } from "node:stream";
import type { FileHandle } from "node:fs/promises";
import { constants } from "node:fs";
import { open, link, unlink } from "node:fs/promises";
import { dirname } from "node:path";
export function validateMaximum(maximum: number): void {
    if (!Number.isSafeInteger(maximum) || maximum < 0 || maximum > 1024 ** 4) {
        throw new Error("Invalid snapshot byte limit");
    }
}
export async function sourceFile(path: string, maximum: number) {
    const descriptor = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const info = await descriptor.stat();
        if (!info.isFile() || info.size > maximum) {
            throw new Error("Snapshot source must be a bounded regular file");
        }
        return descriptor;
    } catch (error) {
        await descriptor.close();
        throw error;
    }
}
export async function destinationFile(path: string) {
    const temporary = `${path}.partial-${crypto.randomUUID()}`;
    const descriptor = await open(
        temporary,
        constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
        0o600,
    );
    let committed = false;
    return {
        descriptor,
        async commit() {
            await descriptor.sync();
            await link(temporary, path);
            committed = true;
            const directory = await open(dirname(path), constants.O_RDONLY | constants.O_DIRECTORY);
            try {
                await directory.sync();
            } finally {
                await directory.close();
            }
        },
        async close(success: boolean) {
            const results = await Promise.allSettled([
                descriptor.close(),
                unlink(temporary).catch((error: NodeJS.ErrnoException) => {
                    if (error.code !== "ENOENT") {
                        throw error;
                    }
                }),
                ...(!success && committed ? [unlink(path)] : []),
            ]);
            for (const result of results) {
                if (result.status === "rejected") {
                    throw result.reason;
                }
            }
            const directory = await open(dirname(path), constants.O_RDONLY | constants.O_DIRECTORY);
            try {
                await directory.sync();
            } finally {
                await directory.close();
            }
        },
    };
}

export function readStream(file: FileHandle, signal?: AbortSignal): Readable {
    async function* chunks() {
        for (;;) {
            signal?.throwIfAborted();
            const buffer = Buffer.allocUnsafe(65536);
            const result = await file.read(buffer, 0, buffer.length, null);
            if (!result.bytesRead) {
                return;
            }
            yield buffer.subarray(0, result.bytesRead);
        }
    }
    return Readable.from(chunks(), { objectMode: false, highWaterMark: 65536 });
}
export function writeStream(file: FileHandle): Writable {
    return new Writable({
        highWaterMark: 65536,
        write(chunk: Buffer, _encoding, callback) {
            void (async () => {
                let offset = 0;
                while (offset < chunk.byteLength) {
                    const result = await file.write(chunk, offset, chunk.byteLength - offset, null);
                    if (!result.bytesWritten) {
                        throw new Error("Snapshot storage write made no progress");
                    }
                    offset += result.bytesWritten;
                }
            })().then(() => callback(), callback);
        },
    });
}
