if (globalThis.ulvia.workspaceFilesVersion !== "v3") {
    const base = globalThis.ulvia;
    const fs = await import("node:fs/promises");
    const path = await import("node:path");
    let pendingTransfers = 0;
    let transferTail = Promise.resolve();
    const transfer = (operation) => {
        if (pendingTransfers >= 32) {
            throw new Error("Too many pending file transfers; use a smaller batch");
        }
        pendingTransfers++;
        const result = transferTail.then(operation);
        transferTail = result.catch(() => {});
        return result.finally(() => {
            pendingTransfers--;
        });
    };
    const target = (value) => {
        if (typeof value !== "string") {
            throw new Error("A workspace file path is required");
        }
        const file = path.resolve(value);
        if (!file.startsWith("/workspace/")) {
            throw new Error("Transfer files belong under /workspace");
        }
        return file;
    };
    globalThis.ulvia = Object.freeze({
        ...base,
        workspaceFilesVersion: "v3",
        async attachFile(value, options = {}) {
            return transfer(async () => {
                const file = target(value),
                    info = await fs.lstat(file);
                if (!info.isFile() || info.size > 4194304) {
                    throw new Error("Attach a regular workspace file of at most 4 MiB");
                }
                const bytes = await fs.readFile(file);
                if (bytes.length > 4194304) {
                    throw new Error("Artifact exceeds 4 MiB");
                }
                const metadata = {
                    path: file,
                    label: options.label ?? path.basename(file),
                    contentType:
                        options.contentType ?? (file.endsWith(".png") ? "image/png" : "application/octet-stream"),
                };
                const digest = `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`;
                const transfer = await base.artifact(metadata, {
                    action: "begin",
                    size: bytes.length,
                    contentType: metadata.contentType,
                    digest,
                });
                try {
                    for (let offset = 0; offset < bytes.length; offset += transfer.chunkBytes) {
                        await base.artifact(metadata, {
                            action: "write",
                            id: transfer.id,
                            offset,
                            base64: bytes.subarray(offset, offset + transfer.chunkBytes).toString("base64"),
                        });
                    }
                    return await base.artifact(metadata, { action: "commit", id: transfer.id });
                } finally {
                    await base.artifact(metadata, { action: "release", id: transfer.id }).catch(() => {});
                }
            });
        },
        async call(contract, capability, input, options = {}) {
            const { uploadFrom, downloadTo, contentType, overwrite, ...settings } = options;
            if (uploadFrom === undefined && downloadTo === undefined) {
                return base.call(contract, capability, input, settings);
            }
            if (uploadFrom !== undefined && downloadTo !== undefined) {
                throw new Error("Choose one file transfer direction");
            }
            return transfer(async () => {
                const rpc = (binary) => base.call(contract, capability, input, { ...settings, binary });
                if (uploadFrom !== undefined) {
                    const file = target(uploadFrom),
                        info = await fs.lstat(file);
                    if (!info.isFile() || info.size > 4194304) {
                        throw new Error("Upload a regular file of at most 4 MiB");
                    }
                    const bytes = await fs.readFile(file);
                    if (bytes.byteLength > 4194304) {
                        throw new Error("Upload exceeds 4 MiB");
                    }
                    const digest = `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`;
                    const transfer = await rpc({
                        action: "begin",
                        size: bytes.byteLength,
                        contentType: contentType ?? "application/octet-stream",
                        digest,
                    });
                    try {
                        for (let offset = 0; offset < bytes.byteLength; offset += transfer.chunkBytes) {
                            await rpc({
                                action: "write",
                                id: transfer.id,
                                offset,
                                base64: bytes.subarray(offset, offset + transfer.chunkBytes).toString("base64"),
                            });
                        }
                        return await rpc({ action: "commit", id: transfer.id });
                    } finally {
                        await rpc({ action: "release", id: transfer.id }).catch(() => {});
                    }
                }
                const file = target(downloadTo);
                await fs.mkdir(path.dirname(file), { recursive: true });
                const temporary = `${file}.ulvia-${crypto.randomUUID()}`;
                const transfer = await rpc({ action: "download" });
                let handle;
                try {
                    handle = await fs.open(temporary, "wx", 0o600);
                    const digest = new Bun.CryptoHasher("sha256");
                    let sizeBytes = 0;
                    for (;;) {
                        const part = await rpc({ action: "read", id: transfer.id, offset: sizeBytes });
                        const bytes = Buffer.from(part.base64, "base64");
                        if (
                            part.offset !== sizeBytes ||
                            bytes.byteLength > transfer.chunkBytes ||
                            sizeBytes + bytes.byteLength > transfer.sizeBytes
                        ) {
                            throw new Error("Invalid file transfer chunk");
                        }
                        await handle.writeFile(bytes);
                        digest.update(bytes);
                        sizeBytes += bytes.byteLength;
                        if (part.eof) {
                            break;
                        }
                        if (!bytes.byteLength) {
                            throw new Error("File transfer made no progress");
                        }
                    }
                    await handle.close();
                    handle = undefined;
                    if (sizeBytes !== transfer.sizeBytes || `sha256:${digest.digest("hex")}` !== transfer.digest) {
                        throw new Error("Downloaded file digest mismatch");
                    }
                    if (overwrite === true) {
                        await fs.rename(temporary, file);
                    } else {
                        await fs.link(temporary, file);
                        await fs.unlink(temporary);
                    }
                    return { path: file, contentType: transfer.contentType, sizeBytes, digest: transfer.digest };
                } finally {
                    await handle?.close().catch(() => {});
                    await fs.rm(temporary, { force: true });
                    await rpc({ action: "release", id: transfer.id }).catch(() => {});
                }
            });
        },
    });
}
