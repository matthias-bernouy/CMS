import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { AgentBinaryTransfers } from "../../../src/runtime/instances/composition/execution/agent/media/transfers";
import type { BinaryOperation } from "../../../src/runtime/instances/composition/execution/agent/media/transferSchema";
const digest = (bytes: Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
function prepared(
    store: AgentBinaryTransfers,
    binding: string,
    operation: Exclude<BinaryOperation, { action: "download" }>,
) {
    const result = store.prepare(binding, operation);
    if (!result.handled) {
        throw new Error("Expected transfer metadata");
    }
    return result.value as { id: string; chunkBytes: number; receivedBytes: number; base64: string; eof: boolean };
}
test("chunked binary bodies preserve exact bytes and never cross private transfer bindings", async () => {
    const store = new AgentBinaryTransfers(),
        bytes = Buffer.alloc(262147);
    for (let n = 0; n < bytes.length; n++) {
        bytes[n] = n % 251;
    }
    const download = await store.capture(
        "read-owner-resource",
        new Blob([bytes]).stream(),
        "image/png",
        new AbortController().signal,
    );
    expect(() => prepared(store, "foreign-owner-resource", { action: "read", id: download.id, offset: 0 })).toThrow(
        "foreign",
    );
    const parts: Buffer[] = [];
    let offset = 0;
    for (;;) {
        const part = prepared(store, "read-owner-resource", { action: "read", id: download.id, offset });
        const bytes = Buffer.from(part.base64, "base64");
        expect(bytes.length).toBeLessThanOrEqual(65536);
        expect(JSON.stringify(part).length).toBeLessThan(128 * 1024);
        parts.push(bytes);
        offset += bytes.length;
        if (part.eof) {
            break;
        }
    }
    expect(Buffer.concat(parts)).toEqual(bytes);
    expect(download.digest).toBe(digest(bytes));
    prepared(store, "read-owner-resource", { action: "release", id: download.id });
    const upload = prepared(store, "upload-owner-resource", {
        action: "begin",
        size: bytes.length,
        contentType: "image/png",
        digest: digest(bytes),
    });
    for (let offset = 0; offset < bytes.length; offset += upload.chunkBytes) {
        prepared(store, "upload-owner-resource", {
            action: "write",
            id: upload.id,
            offset,
            base64: bytes.subarray(offset, offset + upload.chunkBytes).toString("base64"),
        });
    }
    const commit = store.prepare("upload-owner-resource", { action: "commit", id: upload.id });
    expect(commit.handled).toBe(false);
    if (commit.handled) {
        throw new Error("Missing body");
    }
    expect(commit.body.contentLength).toBe(bytes.length);
    expect(Buffer.from(await new Response(commit.body.stream).arrayBuffer())).toEqual(bytes);
    expect(() => store.prepare("upload-owner-resource", { action: "commit", id: upload.id })).toThrow("released");
    expect(store.usage()).toEqual({ handles: 0, pending: 0, reservedBytes: 0 });
    store.close();
});
test("invalid chunks and incomplete or mismatched digests never produce an upload body", () => {
    const store = new AgentBinaryTransfers(),
        bytes = Buffer.from("private file bytes");
    const upload = prepared(store, "private-resource", {
        action: "begin",
        size: bytes.length,
        contentType: "application/octet-stream",
        digest: digest(bytes),
    });
    for (const operation of [
        { action: "write", id: upload.id, offset: 1, base64: bytes.toString("base64") },
        { action: "write", id: upload.id, offset: 0, base64: "%%%" },
        { action: "commit", id: upload.id },
    ] as const) {
        expect(() => store.prepare("private-resource", operation)).toThrow();
    }
    prepared(store, "private-resource", {
        action: "write",
        id: upload.id,
        offset: 0,
        base64: Buffer.alloc(bytes.length).toString("base64"),
    });
    expect(() => store.prepare("private-resource", { action: "commit", id: upload.id })).toThrow("digest");
    store.close();
    expect(store.usage().reservedBytes).toBe(0);
});
test("oversized and cancelled reads release their bodies and all reserved memory", async () => {
    const store = new AgentBinaryTransfers();
    let cancelled = false;
    const oversized = new ReadableStream<Uint8Array>({
        start(controller) {
            controller.enqueue(new Uint8Array(4 * 1024 ** 2 + 1));
        },
        cancel() {
            cancelled = true;
        },
    });
    await expect(store.capture("resource", oversized, "image/png", new AbortController().signal)).rejects.toThrow(
        "4 MiB",
    );
    expect(cancelled).toBe(true);
    expect(store.usage()).toEqual({ handles: 0, pending: 0, reservedBytes: 0 });
    const waiting = new ReadableStream<Uint8Array>({
        cancel() {
            cancelled = true;
        },
    });
    cancelled = false;
    const pending = store.capture("resource", waiting, "image/png", new AbortController().signal);
    store.close();
    await expect(pending).rejects.toThrow();
    expect(cancelled).toBe(true);
    expect(store.usage()).toEqual({ handles: 0, pending: 0, reservedBytes: 0 });
});
test("the run has bounded aggregate bytes and handles, including empty uploads", () => {
    const store = new AgentBinaryTransfers();
    for (let i = 0; i < 4; i++) {
        prepared(store, "resource", {
            action: "begin",
            size: 0,
            contentType: "text/plain",
            digest: digest(new Uint8Array()),
        });
    }
    expect(() =>
        prepared(store, "resource", {
            action: "begin",
            size: 0,
            contentType: "text/plain",
            digest: digest(new Uint8Array()),
        }),
    ).toThrow("capacity");
    store.close();
    const bytes = new AgentBinaryTransfers();
    for (let i = 0; i < 2; i++) {
        prepared(bytes, "resource", {
            action: "begin",
            size: 4 * 1024 ** 2,
            contentType: "text/plain",
            digest: digest(new Uint8Array()),
        });
    }
    expect(() =>
        prepared(bytes, "resource", {
            action: "begin",
            size: 1,
            contentType: "text/plain",
            digest: digest(new Uint8Array()),
        }),
    ).toThrow("capacity");
    bytes.close();
});
