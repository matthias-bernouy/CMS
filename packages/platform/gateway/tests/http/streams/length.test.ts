import { expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import type { ClientRequest } from "node:http";
import { pipeHttpBody } from "cms-gateway/invocation/node-http/pipeBody";

test("known-length uploads reject overflow before writing extra bytes and reject truncation before request end", async () => {
    for (const [actual, declared] of [
        [4, 4],
        [3, 4],
        [5, 4],
    ] as const) {
        let written = 0;
        let ended = false;
        let destroyed = false;
        const request = Object.assign(new EventEmitter(), {
            write: (value: Uint8Array) => {
                written += value.byteLength;
                return true;
            },
            end: () => {
                ended = true;
            },
            destroy: () => {
                destroyed = true;
            },
        });
        const body = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(new Uint8Array(actual));
                controller.close();
            },
        });
        const pending = pipeHttpBody(
            body,
            request as ClientRequest,
            new AbortController().signal,
            8,
            undefined,
            declared,
        );
        if (actual === declared) {
            await pending;
        } else {
            await expect(pending).rejects.toThrow("declared content length");
        }
        expect(written).toBe(actual > declared ? 0 : actual);
        expect(ended).toBe(actual === declared);
        expect(destroyed).toBe(actual !== declared);
        expect(body.locked).toBe(false);
    }
});

test("unknown-length upload chunks must be actual bytes and rejection releases pending producers", async () => {
    let written = 0;
    let cancelled = false;
    const request = Object.assign(new EventEmitter(), {
        write: () => {
            written++;
            return true;
        },
        destroy: () => {},
    });
    const body = new ReadableStream<Uint8Array>({
        start(controller) {
            controller.enqueue("not bytes" as never);
        },
        cancel() {
            cancelled = true;
            return new Promise<void>(() => {});
        },
    });
    await expect(pipeHttpBody(body, request as ClientRequest, new AbortController().signal, 8)).rejects.toThrow(
        "non-byte chunk",
    );
    expect(written).toBe(0);
    expect(cancelled).toBe(true);
    expect(body.locked).toBe(false);
});
