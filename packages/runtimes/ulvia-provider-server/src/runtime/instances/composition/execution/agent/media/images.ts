import { beforeDispatchBackoff } from "../state/recovery/backpressure";
import type { CaptureEvidence } from "../../stores/diagnostics/composition";
import type { createProviderGateway } from "../../../../../gateway/createProviderGateway";
import type { GatewayActor } from "@bernouy/cms-gateway";
type Gateway = Awaited<ReturnType<typeof createProviderGateway>>;
/** Transfer PNGs through admitted contracts; generated code receives references, never model credentials. */
export function agentImages(options: {
    gateway: Gateway;
    actor(): Promise<GatewayActor>;
    current(): Promise<void>;
    signal: AbortSignal;
    event(type: string, text: string): Promise<void>;
    capture?: CaptureEvidence;
}) {
    const items = new Map<string, { id: string; label: string }>();
    const retained = new Set<string>();
    const remove = async (id: string) => {
        const idempotencyKey = crypto.randomUUID();
        const cleanupSignal = AbortSignal.timeout(120000);
        const result = await beforeDispatchBackoff(
            async () =>
                options.gateway.invoker.invoke({
                    siteId: options.gateway.siteId,
                    actor: await options.actor(),
                    contractId: "ulvia/llm",
                    capabilityId: "media.delete",
                    input: { mediaId: id },
                    idempotencyKey,
                    signal: cleanupSignal,
                }),
            cleanupSignal,
        );
        if (result.kind !== "success") {
            throw new Error("Image cleanup remains unconfirmed");
        }
        retained.delete(id);
    };
    return {
        references: () => [...items.values()],
        async attach(stream: ReadableStream<Uint8Array>, contentType: string, label: string) {
            if (contentType.split(";")[0] !== "image/png") {
                await stream.cancel();
                throw new Error("Only PNG model inputs are currently supported");
            }
            const reader = stream.getReader();
            const chunks: Uint8Array[] = [];
            let size = 0;
            try {
                for (;;) {
                    options.signal.throwIfAborted();
                    const part = await reader.read();
                    if (part.done) {
                        break;
                    }
                    size += part.value.length;
                    if (size > 4194304) {
                        throw new Error("Image input exceeds 4 MiB");
                    }
                    chunks.push(part.value);
                }
            } finally {
                await reader.cancel().catch(() => {});
                reader.releaseLock();
            }
            await options.current();
            const bytes = Buffer.concat(chunks);
            await options.capture?.("image.bytes", { mediaType: "image/png", label, base64: bytes.toString("base64") });
            const digest = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
            let item = items.get(digest);
            if (!item) {
                const id = crypto.randomUUID();
                retained.add(id);
                const result = await beforeDispatchBackoff(async () => {
                    await options.current();
                    return options.gateway.invoker.invoke({
                        siteId: options.gateway.siteId,
                        actor: await options.actor(),
                        contractId: "ulvia/llm",
                        capabilityId: "media.upload",
                        input: { mediaId: id },
                        binaryBody: {
                            stream: new Blob([bytes]).stream(),
                            contentType: "image/png",
                            contentLength: bytes.length,
                        },
                        signal: options.signal,
                    });
                }, options.signal);
                if (result.kind !== "success") {
                    throw new Error("Private model image upload failed");
                }
                item = { id, label };
                items.set(digest, item);
                if (items.size > 4) {
                    const oldest = items.entries().next().value!;
                    await remove(oldest[1].id);
                    items.delete(oldest[0]);
                }
            }
            // Repeated bytes retain one media object, but the latest read supplies its caption and order.
            item.label = label;
            items.delete(digest);
            items.set(digest, item);
            const metadata = { kind: "model-image", ...item, digest: `sha256:${digest}`, sizeBytes: bytes.length };
            await options.event("image.attached", JSON.stringify(metadata));
            return metadata;
        },
        async close() {
            const results = await Promise.allSettled([...retained].map(remove));
            const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
            if (failed.length) {
                throw new AggregateError(
                    failed.map((r) => r.reason),
                    "Image cleanup failed",
                );
            }
        },
    };
}
