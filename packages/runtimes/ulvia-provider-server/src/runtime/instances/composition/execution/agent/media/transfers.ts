import { createHash } from "node:crypto";
import { WorkspaceBridgeRefusal } from "@bernouy/sandbox/worker";
import type { BinaryOperation } from "./transferSchema";
import { readTransferBody } from "./readTransferBody";
const maximum = 4 * 1024 ** 2,
    chunkBytes = 65536;
type Entry = {
    binding: string;
    bytes: Buffer;
    contentType: string;
    digest: string;
    cursor: number;
    upload: boolean;
    expires: ReturnType<typeof setTimeout>;
};
/** One run owns at most four handles and 8 MiB. Bytes never enter model activity or persisted tool arguments. */
export class AgentBinaryTransfers {
    private readonly entries = new Map<string, Entry>();
    private reserved = 0;
    private readonly pending = new Set<AbortController>();
    private closed = false;
    constructor(
        private readonly evidence?: (value: {
            direction: string;
            contentType: string;
            digest: string;
            base64: string;
        }) => Promise<void>,
    ) {}
    private admit(size: number) {
        if (!Number.isSafeInteger(size) || size < 0 || size > maximum) {
            throw new WorkspaceBridgeRefusal("Invalid binary transfer size.");
        }
        if (this.closed || this.entries.size + this.pending.size >= 4 || this.reserved + size > 2 * maximum) {
            throw new WorkspaceBridgeRefusal(
                "Binary transfer capacity reached; release an owned transfer before opening another.",
            );
        }
        this.reserved += size;
    }
    private remove(id: string) {
        const entry = this.entries.get(id);
        if (entry) {
            clearTimeout(entry.expires);
            this.reserved -= entry.bytes.byteLength;
            this.entries.delete(id);
        }
    }
    private put(binding: string, bytes: Buffer, contentType: string, digest: string, upload: boolean) {
        const id = crypto.randomUUID();
        const expires = setTimeout(() => this.remove(id), 300000);
        expires.unref();
        this.entries.set(id, { binding, bytes, contentType, digest, cursor: 0, upload, expires });
        return { id, contentType, sizeBytes: bytes.byteLength, digest, chunkBytes };
    }
    async capture(binding: string, stream: ReadableStream<Uint8Array>, contentType: string, signal: AbortSignal) {
        const controller = new AbortController();
        let admitted = false;
        try {
            this.admit(maximum);
            admitted = true;
            this.pending.add(controller);
        } catch (error) {
            await stream.cancel().catch(() => {});
            throw error;
        }
        try {
            const bytes = await readTransferBody(stream, AbortSignal.any([signal, controller.signal]));
            this.reserved -= maximum;
            admitted = false;
            this.reserved += bytes.byteLength;
            const metadata = this.put(
                binding,
                bytes,
                contentType,
                `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
                false,
            );
            try {
                await this.evidence?.({
                    direction: "download",
                    contentType,
                    digest: metadata.digest,
                    base64: bytes.toString("base64"),
                });
                return metadata;
            } catch (error) {
                this.remove(metadata.id);
                throw error;
            }
        } finally {
            if (admitted) {
                this.reserved -= maximum;
            }
            this.pending.delete(controller);
        }
    }
    prepare(
        binding: string,
        operation: Exclude<BinaryOperation, { action: "download" }>,
    ):
        | { handled: true; value: unknown }
        | {
              handled: false;
              digest: string;
              body: { stream: ReadableStream<Uint8Array>; contentType: string; contentLength: number };
              recordEvidence(): Promise<void> | undefined;
          } {
        if (operation.action === "begin") {
            if (!/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/iu.test(operation.contentType)) {
                throw new WorkspaceBridgeRefusal("Invalid binary content type.");
            }
            this.admit(operation.size);
            return {
                handled: true,
                value: this.put(binding, Buffer.alloc(operation.size), operation.contentType, operation.digest, true),
            };
        }
        const entry = this.entries.get(operation.id);
        if (!entry || entry.binding !== binding) {
            throw new WorkspaceBridgeRefusal(
                "Binary transfer is expired, foreign or already released; no capability was dispatched.",
            );
        }
        if (operation.action === "release") {
            this.remove(operation.id);
            return { handled: true, value: { released: true } };
        }
        if (operation.action === "read") {
            if (entry.upload || entry.cursor !== operation.offset) {
                throw new WorkspaceBridgeRefusal("Binary reader position does not match the owned transfer.");
            }
            const part = entry.bytes.subarray(entry.cursor, entry.cursor + chunkBytes);
            entry.cursor += part.byteLength;
            return {
                handled: true,
                value: {
                    offset: operation.offset,
                    base64: part.toString("base64"),
                    eof: entry.cursor === entry.bytes.byteLength,
                },
            };
        }
        if (!entry.upload) {
            throw new WorkspaceBridgeRefusal("Binary operation requires an owned upload transfer.");
        }
        if (operation.action === "write") {
            const bytes = Buffer.from(operation.base64, "base64");
            if (
                bytes.byteLength > chunkBytes ||
                bytes.toString("base64") !== operation.base64 ||
                operation.offset !== entry.cursor ||
                entry.cursor + bytes.byteLength > entry.bytes.byteLength
            ) {
                throw new WorkspaceBridgeRefusal("Binary upload chunk, position or declared length is invalid.");
            }
            entry.bytes.set(bytes, entry.cursor);
            entry.cursor += bytes.byteLength;
            return { handled: true, value: { receivedBytes: entry.cursor } };
        }
        if (
            entry.cursor !== entry.bytes.byteLength ||
            `sha256:${createHash("sha256").update(entry.bytes).digest("hex")}` !== entry.digest
        ) {
            throw new WorkspaceBridgeRefusal(
                "Binary upload is incomplete or its digest does not match; no capability was dispatched.",
            );
        }
        const body = {
            stream: new Blob([new Uint8Array(entry.bytes)]).stream(),
            contentType: entry.contentType,
            contentLength: entry.bytes.byteLength,
        };
        this.remove(operation.id);
        return {
            handled: false,
            digest: entry.digest,
            body,
            recordEvidence: () =>
                this.evidence?.({
                    direction: "upload",
                    contentType: entry.contentType,
                    digest: entry.digest,
                    base64: entry.bytes.toString("base64"),
                }),
        };
    }
    close() {
        this.closed = true;
        for (const controller of this.pending) {
            controller.abort();
        }
        for (const id of this.entries.keys()) {
            this.remove(id);
        }
    }
    usage() {
        return { handles: this.entries.size, pending: this.pending.size, reservedBytes: this.reserved };
    }
}
