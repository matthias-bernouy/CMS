import { createDecipheriv, createHash } from "node:crypto";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { SnapshotFileOptions, SealedSnapshotFile } from "../interfaces/SnapshotFile";
import { bindingBytes, validateManifest } from "./binding";
import { validateMaximum, sourceFile, destinationFile, readStream, writeStream } from "./files";
export async function openSnapshotFile(options: SnapshotFileOptions, manifest: SealedSnapshotFile): Promise<void> {
    options = { ...options, binding: { ...options.binding } };
    options.signal?.throwIfAborted();
    validateMaximum(options.maxBytes);
    validateManifest(manifest, options.binding, options.maxBytes);
    manifest = { ...manifest, binding: { ...manifest.binding } };
    const source = await sourceFile(options.source, options.maxBytes);
    let output: Awaited<ReturnType<typeof destinationFile>> | undefined;
    let key: Buffer | undefined;
    let success = false;
    try {
        if ((await source.stat()).size !== manifest.ciphertextBytes) {
            throw new Error("Snapshot ciphertext size mismatch");
        }
        key = Buffer.from(await options.keys.unwrap(manifest.wrappedKey, manifest.keyId));
        if (key.length !== 32) {
            throw new Error("Snapshot data key must contain 32 bytes");
        }
        options.signal?.throwIfAborted();
        output = await destinationFile(options.destination);
        const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(manifest.iv, "base64"));
        decipher.setAAD(bindingBytes(options.binding));
        decipher.setAuthTag(Buffer.from(manifest.tag, "base64"));
        const digest = createHash("sha256");
        let bytes = 0;
        const meter = new Transform({
            transform(chunk: Buffer, _encoding, callback) {
                bytes += chunk.byteLength;
                if (bytes > options.maxBytes) {
                    callback(new Error("Snapshot plaintext exceeds its byte limit"));
                    return;
                }
                digest.update(chunk);
                callback(null, chunk);
            },
        });
        await pipeline(readStream(source, options.signal), decipher, meter, writeStream(output.descriptor), {
            signal: options.signal,
        });
        if (bytes !== manifest.plaintextBytes || digest.digest("hex") !== manifest.plaintextDigest) {
            throw new Error("Snapshot plaintext digest mismatch");
        }
        await output.commit();
        success = true;
    } finally {
        key?.fill(0);
        try {
            await source.close();
        } finally {
            await output?.close(success);
        }
    }
}
