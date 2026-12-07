import { constants, renameSync } from "node:fs";
import { chmod, lstat, mkdir, open, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { isAbsolute, join } from "node:path";
import { clientOrigin } from "@bernouy/ulvia-client";

export type ClientConnection = Readonly<{
    schema: "ulvia.http-client.v1";
    origin: string;
    token: string;
    generation: string;
}>;

export async function readConnection(directory: string): Promise<ClientConnection> {
    const handle = await open(join(directory, "connection.json"), constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
        const stat = await handle.stat();
        if (!stat.isFile() || stat.size > 8192 || (stat.mode & 0o077) !== 0) {
            throw new Error("Connection must be a private bounded file");
        }
        const bytes = Buffer.alloc(8193);
        const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
        if (bytesRead > 8192) {
            throw new Error("Connection is too large");
        }
        const value = JSON.parse(bytes.subarray(0, bytesRead).toString("utf8")) as ClientConnection;
        if (
            !value ||
            Object.keys(value).sort().join(",") !== "generation,origin,schema,token" ||
            value.schema !== "ulvia.http-client.v1" ||
            clientOrigin(value.origin) !== value.origin ||
            !/^pat_[A-Za-z0-9_-]{43}$/u.test(value.token) ||
            !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(value.generation)
        ) {
            throw new Error("Invalid saved connection");
        }
        return value;
    } finally {
        await handle.close();
    }
}

export async function saveConnection(
    directory: string,
    origin: string,
    token: string,
    options: { signal?: AbortSignal; expiresAt?: number } = {},
): Promise<void> {
    options.signal?.throwIfAborted();
    if (!/^pat_[A-Za-z0-9_-]{43}$/u.test(token)) {
        throw new Error("A valid personal access token is required");
    }
    if (!isAbsolute(directory)) {
        throw new Error("Client configuration directory must be absolute");
    }
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const stat = await lstat(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
        throw new Error("Client configuration requires a real directory");
    }
    await chmod(directory, 0o700);
    const temporary = join(directory, `${randomUUID()}.tmp`);
    let committed = false;
    try {
        await writeFile(
            temporary,
            JSON.stringify({
                schema: "ulvia.http-client.v1",
                origin: clientOrigin(origin),
                token,
                generation: randomUUID(),
            }),
            { flag: "wx", mode: 0o600 },
        );
        options.signal?.throwIfAborted();
        if (options.expiresAt !== undefined && Date.now() >= options.expiresAt) {
            throw new DOMException("Connection expired before commit", "TimeoutError");
        }
        // Keep the final validity check and atomic commit in one synchronous turn.
        renameSync(temporary, join(directory, "connection.json"));
        committed = true;
    } finally {
        if (!committed) {
            await rm(temporary, { force: true });
        }
    }
}

export async function forgetConnection(directory: string): Promise<void> {
    await rm(join(directory, "connection.json"), { force: true });
    try {
        await rm(join(directory, "schemas.json"), { force: true });
    } catch {
        /* Optional metadata cleanup cannot make a completed logout fail. */
    }
}
