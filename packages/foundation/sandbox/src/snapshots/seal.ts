import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { SnapshotFileOptions, SealedSnapshotFile } from "../interfaces/SnapshotFile";
import { bindingBytes, validateManifest } from "./binding";
import { validateMaximum, sourceFile, destinationFile, readStream, writeStream } from "./files";
export async function sealSnapshotFile(options: SnapshotFileOptions): Promise<SealedSnapshotFile> {
    options = { ...options, binding: { ...options.binding } };
    options.signal?.throwIfAborted();
    validateMaximum(options.maxBytes);
    const aad = bindingBytes(options.binding);
    const source = await sourceFile(options.source, options.maxBytes);
    let output: Awaited<ReturnType<typeof destinationFile>> | undefined;
    let key: Buffer | undefined;
    let success = false;
    try {
        const generated = await options.keys.generateDek();
        key = Buffer.from(generated.plaintext);
        if (key.length !== 32) {
            throw new Error("Snapshot data key must contain 32 bytes");
        }
        options.signal?.throwIfAborted();
        output = await destinationFile(options.destination);
        const iv = randomBytes(12);
        const cipher = createCipheriv("aes-256-gcm", key, iv);
        cipher.setAAD(aad);
        const digest = createHash("sha256");
        let bytes = 0;
        const meter = new Transform({
            transform(chunk: Buffer, _encoding, callback) {
                bytes += chunk.byteLength;
                if (bytes > options.maxBytes) {
                    callback(new Error("Snapshot source grew beyond its byte limit"));
                    return;
                }
                digest.update(chunk);
                callback(null, chunk);
            },
        });
        await pipeline(readStream(source, options.signal), meter, cipher, writeStream(output.descriptor), {
            signal: options.signal,
        });
        const manifest: SealedSnapshotFile = {
            version: 1,
            binding: { ...options.binding },
            keyId: generated.keyId,
            wrappedKey: generated.wrapped,
            iv: iv.toString("base64"),
            tag: cipher.getAuthTag().toString("base64"),
            plaintextDigest: digest.digest("hex"),
            plaintextBytes: bytes,
            ciphertextBytes: bytes,
        };
        validateManifest(manifest, options.binding, options.maxBytes);
        await output.commit();
        success = true;
        return manifest;
    } finally {
        key?.fill(0);
        try {
            await source.close();
        } finally {
            await output?.close(success);
        }
    }
}
