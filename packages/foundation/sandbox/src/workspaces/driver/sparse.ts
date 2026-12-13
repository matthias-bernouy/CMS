import { constants, open, unlink } from "node:fs/promises";
/** Copy exact bytes while keeping zero-filled workspace blocks sparse; never replace an existing target. */
export async function copyWorkspaceDisk(
    source: string,
    destination: string,
    expectedBytes: number,
    signal: AbortSignal,
) {
    signal.throwIfAborted();
    const input = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW);
    let output: Awaited<ReturnType<typeof open>> | undefined;
    let complete = false;
    try {
        const info = await input.stat();
        if (!info.isFile() || info.size !== expectedBytes) {
            throw new Error("Workspace copy source size/type differs from its profile");
        }
        output = await open(
            destination,
            constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
            0o600,
        );
        await output.truncate(expectedBytes);
        const buffer = Buffer.alloc(1024 * 1024);
        const zeros = Buffer.alloc(buffer.length);
        let position = 0;
        while (position < expectedBytes) {
            signal.throwIfAborted();
            const { bytesRead } = await input.read(
                buffer,
                0,
                Math.min(buffer.length, expectedBytes - position),
                position,
            );
            if (!bytesRead) {
                throw new Error("Workspace copy source was truncated");
            }
            const bytes = buffer.subarray(0, bytesRead);
            if (!bytes.equals(zeros.subarray(0, bytesRead))) {
                let written = 0;
                while (written < bytesRead) {
                    const part = await output.write(bytes, written, bytesRead - written, position + written);
                    if (!part.bytesWritten) {
                        throw new Error("Workspace copy made no write progress");
                    }
                    written += part.bytesWritten;
                }
            }
            position += bytesRead;
        }
        if ((await input.stat()).size !== expectedBytes) {
            throw new Error("Workspace source changed size during copy");
        }
        await output.sync();
        signal.throwIfAborted();
        complete = true;
    } finally {
        await input.close();
        if (output) {
            await output.close();
            if (!complete) {
                await unlink(destination);
            }
        }
    }
}
