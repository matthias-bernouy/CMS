import { SystemJobError } from "@bernouy/system-jobs";
import type { JobAuthority } from "@bernouy/system-jobs";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import type { ModelMediaStore, ModelImage } from "../interfaces/Llm";

/** Immutable owner-private PNG inputs. Bytes never become prompt text or public URLs. */
export class ModelMedia {
    constructor(
        private readonly authority: JobAuthority,
        private readonly store: ModelMediaStore,
    ) {}
    async upload(context: ProviderCapabilityInvocationContext, id: string) {
        const owner = await this.authority.owner(context);
        const body = context.binaryBody;
        if (!body || body.contentType?.split(";")[0] !== "image/png") {
            await body?.stream.cancel();
            throw new SystemJobError("INVALID_INPUT");
        }
        const reader = body.stream.getReader();
        const chunks: Uint8Array[] = [];
        let size = 0;
        try {
            for (;;) {
                context.signal?.throwIfAborted();
                const next = await reader.read();
                if (next.done) {
                    break;
                }
                size += next.value.byteLength;
                if (size > 4194304) {
                    throw new SystemJobError("INVALID_INPUT");
                }
                chunks.push(next.value);
            }
        } finally {
            await reader.cancel().catch(() => {});
            reader.releaseLock();
        }
        const bytes = Buffer.concat(chunks);
        if (
            bytes.length < 24 ||
            bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
            bytes.subarray(12, 16).toString() !== "IHDR"
        ) {
            throw new SystemJobError("INVALID_INPUT");
        }
        const width = bytes.readUInt32BE(16),
            height = bytes.readUInt32BE(20);
        if (!width || !height || width > 4096 || height > 16384 || width * height > 12000000) {
            throw new SystemJobError("INVALID_INPUT");
        }
        await this.authority.current(context);
        const digest = `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`;
        const record = { id, digest, sizeBytes: bytes.length, base64: bytes.toString("base64") };
        if (!(await this.store.put(owner, record))) {
            const previous = await this.store.get(owner, id);
            if (!previous?.base64 || previous.digest !== digest) {
                throw new SystemJobError("IDEMPOTENCY_CONFLICT");
            }
        }
        return { id, digest, sizeBytes: bytes.length };
    }
    async images(context: ProviderCapabilityInvocationContext, ids: readonly string[]): Promise<ModelImage[]> {
        const owner = await this.authority.owner(context);
        if (ids.length > 4 || new Set(ids).size !== ids.length) {
            throw new SystemJobError("INVALID_INPUT");
        }
        const images: ModelImage[] = [];
        for (const id of ids) {
            const record = await this.store.get(owner, id);
            if (!record?.base64) {
                throw new SystemJobError("NOT_FOUND");
            }
            const bytes = Buffer.from(record.base64, "base64");
            if (
                bytes.length > 4194304 ||
                bytes.length !== record.sizeBytes ||
                `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}` !== record.digest
            ) {
                throw new SystemJobError("CORE_UNAVAILABLE");
            }
            images.push({ id, mediaType: "image/png", bytes });
        }
        await this.authority.current(context);
        return images;
    }
    async remove(context: ProviderCapabilityInvocationContext, id: string): Promise<{ deleted: true }> {
        const owner = await this.authority.owner(context);
        const record = await this.store.get(owner, id);
        if (!record) {
            throw new SystemJobError("NOT_FOUND");
        }
        await this.authority.current(context);
        await this.store.remove(owner, record);
        return { deleted: true };
    }
}
