import { expect, test } from "bun:test";
import { sourceDelegationHash } from "@bernouy/cms-gateway/source/delegation";
import { delegatedExecutionFixture } from "./fixture";
import { sourceFixture } from "../../../../../../sources/tests/fixture";

test("native binary roots close at EOF/error/cancellation and release readers even when cancellation hooks stall", async () => {
    for (const mode of ["eof", "error", "cancel"] as const) {
        const base = (await sourceFixture()).capabilities[0]!;
        const f = await delegatedExecutionFixture({
            capabilities: [
                {
                    ...base,
                    output: { type: "binary", maxBytes: 4 },
                    bindings: base.bindings.map((binding) => ({
                        ...binding,
                        response: { ...binding.response, contentTypes: ["application/octet-stream"] },
                    })),
                },
            ],
        });
        let controller!: ReadableStreamDefaultController<Uint8Array>;
        const body = new ReadableStream<Uint8Array>({
            start(value) {
                controller = value;
                value.enqueue(new Uint8Array(1));
            },
            cancel: () => new Promise<void>(() => {}),
        });
        f.hooks.rootResponse = () => ({ stream: body, contentType: "application/octet-stream" });
        const result = await f.gateway.invoke(f.invocation);
        if (result.kind !== "binary") {
            throw new Error("Expected a binary root");
        }
        const reference = { ...f.scope, hash: sourceDelegationHash(f.root().delegation!.ticket) };
        expect(await f.store.get(reference, f.state.now)).not.toBeNull();
        if (mode === "cancel") {
            await result.stream.cancel("consumer stopped");
        } else if (mode === "eof") {
            controller.close();
            expect((await new Response(result.stream).arrayBuffer()).byteLength).toBe(1);
        } else {
            controller.error(new Error("source interrupted"));
            await expect(new Response(result.stream).arrayBuffer()).rejects.toThrow("source interrupted");
        }
        expect(body.locked).toBe(false);
        expect(await f.store.get(reference, f.state.now)).toBeNull();
        expect(f.counts.close).toBe(1);
    }
});
