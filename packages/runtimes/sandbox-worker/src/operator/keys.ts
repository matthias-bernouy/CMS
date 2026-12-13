import { LocalKekRingProvider } from "@bernouy/envelope-crypto";
import { randomBytes } from "node:crypto";
import { dirname, isAbsolute } from "node:path";
import { lstat, open } from "node:fs/promises";
export async function initializeWorkerKeys(file: string) {
    if (!isAbsolute(file)) {
        throw new Error("Worker key file must be absolute");
    }
    const parent = await lstat(dirname(file));
    if (
        !parent.isDirectory() ||
        parent.isSymbolicLink() ||
        (parent.mode & 0o077) !== 0 ||
        parent.uid !== process.getuid!()
    ) {
        throw new Error("Initialize keys only in an existing private owned directory");
    }
    const master = randomBytes(32),
        keys = new LocalKekRingProvider("primary", { primary: master });
    const metadata = await keys.generateDek();
    const descriptor = await open(file, "wx", 0o600);
    try {
        await descriptor.writeFile(
            JSON.stringify({
                format: "sandbox-worker-keys/v1",
                activeKeyId: "primary",
                keys: { primary: master.toString("base64") },
                metadata: { keyId: metadata.keyId, wrapped: metadata.wrapped },
            }),
        );
        await descriptor.sync();
    } finally {
        metadata.plaintext.fill(0);
        master.fill(0);
        await descriptor.close();
    }
    const directory = await open(dirname(file), "r");
    try {
        await directory.sync();
    } finally {
        await directory.close();
    }
}
