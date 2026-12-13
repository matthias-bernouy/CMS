import { expect, test } from "bun:test";
import { ModelMedia } from "../src/core/media";
import type { ModelMediaStore, MediaRecord } from "@bernouy/llm";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aLu0AAAAASUVORK5CYII=",
    "base64",
);
function fixture() {
    const rows = new Map<string, MediaRecord>();
    let allowed = true,
        writes = 0;
    const current = async () => {
        if (!allowed) {
            throw new Error("revoked");
        }
    };
    const store: ModelMediaStore = {
        async get(owner, id) {
            return structuredClone(rows.get(JSON.stringify([owner, id])) ?? null);
        },
        async put(owner, record) {
            const key = JSON.stringify([owner, record.id]);
            if (rows.has(key)) {
                return false;
            }
            writes++;
            rows.set(key, structuredClone(record));
            return true;
        },
        async remove(owner, record) {
            rows.set(JSON.stringify([owner, record.id]), { ...record, base64: null });
        },
    };
    const media = new ModelMedia(
        {
            current,
            owner: async (c) => {
                await current();
                return JSON.stringify([c.siteId, c.sourceInstallationId]);
            },
        },
        store,
    );
    const context = (
        owner = "provider-a",
        site = "instance-a",
        bytes: Uint8Array = png,
    ): ProviderCapabilityInvocationContext => ({
        siteId: site,
        providerId: "receiver",
        sourceInstallationId: owner,
        requestId: "request",
        contractVersion: "1.1.0",
        binaryBody: {
            stream: new Blob([new Uint8Array(bytes)]).stream(),
            contentType: "image/png",
            contentLength: bytes.length,
        },
    });
    return {
        media,
        context,
        writes: () => writes,
        revoke: () => {
            allowed = false;
        },
    };
}
test("image bytes are owner-private across Providers and instances; deletion and immutable IDs prevent resurrection", async () => {
    const f = fixture(),
        id = crypto.randomUUID();
    const metadata = await f.media.upload(f.context(), id);
    expect(metadata.sizeBytes).toBe(png.length);
    expect((await f.media.images(f.context(), [id]))[0]!.bytes).toEqual(png);
    await expect(f.media.images(f.context("provider-b"), [id])).rejects.toThrow("NOT_FOUND");
    await expect(f.media.images(f.context("provider-a", "instance-b"), [id])).rejects.toThrow("NOT_FOUND");
    await expect(f.media.remove(f.context("provider-b"), id)).rejects.toThrow("NOT_FOUND");
    expect(await f.media.upload(f.context(), id)).toEqual(metadata);
    expect(f.writes()).toBe(1);
    await f.media.remove(f.context(), id);
    await f.media.remove(f.context(), id);
    await expect(f.media.images(f.context(), [id])).rejects.toThrow("NOT_FOUND");
    await expect(f.media.upload(f.context(), id)).rejects.toThrow("IDEMPOTENCY_CONFLICT");
});
test("invalid and oversized image streams refuse before storing and release their reader", async () => {
    const f = fixture();
    await expect(
        f.media.upload(f.context("provider-a", "instance-a", new Uint8Array(24)), crypto.randomUUID()),
    ).rejects.toThrow("INVALID_INPUT");
    let cancelled = false;
    const context = f.context();
    const stream = new ReadableStream<Uint8Array>({
        pull(c) {
            c.enqueue(new Uint8Array(1024 * 1024));
        },
        cancel() {
            cancelled = true;
        },
    });
    await expect(
        f.media.upload({ ...context, binaryBody: { stream, contentType: "image/png" } }, crypto.randomUUID()),
    ).rejects.toThrow("INVALID_INPUT");
    expect(cancelled).toBe(true);
    expect(f.writes()).toBe(0);
});
test("revocation during upload cannot commit bytes; duplicate image references refuse", async () => {
    const f = fixture();
    const stream = new ReadableStream<Uint8Array>({
        start(c) {
            c.enqueue(png);
            c.close();
            f.revoke();
        },
    });
    await expect(
        f.media.upload({ ...f.context(), binaryBody: { stream, contentType: "image/png" } }, crypto.randomUUID()),
    ).rejects.toThrow("revoked");
    expect(f.writes()).toBe(0);
    const next = fixture(),
        id = crypto.randomUUID();
    await next.media.upload(next.context(), id);
    await expect(next.media.images(next.context(), [id, id])).rejects.toThrow("INVALID_INPUT");
});
