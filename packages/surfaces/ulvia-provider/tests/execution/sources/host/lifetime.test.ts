import { expect, test } from "bun:test";
import { createSourceHostHandler, createSourceHostResource } from "@bernouy/ulvia-provider/sources";
import { sourceHostFixture } from "./fixture";

test("native host retains response leases through EOF/error and releases on cancellation even when upstream cleanup stalls", async () => {
    const f = await sourceHostFixture();
    for (const mode of ["eof", "error", "cancel", "abort"] as const) {
        let controller: ReadableStreamDefaultController<Uint8Array>;
        let cancelled = 0;
        const body = new ReadableStream<Uint8Array>({
            start(value) {
                controller = value;
            },
            cancel: () => {
                cancelled++;
                return new Promise<void>(() => {});
            },
        });
        const resource = await createSourceHostResource({
            ...f.options,
            runtime: { ...f.runtime, fetch: async () => new Response(body) },
        });
        const handler = createSourceHostHandler({
            ...f.hostOptions,
            authenticateInvocation: async () => f.lease(resource),
        });
        const abort = new AbortController();
        const response = await handler(new Request("https://source.test/resource", { signal: abort.signal }));
        const releases = f.hooks.releases;
        if (mode === "eof") {
            controller!.enqueue(new Uint8Array([1]));
            controller!.close();
            expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1]));
        } else if (mode === "error") {
            controller!.error(new Error("Private stream failure"));
            await expect(response.arrayBuffer()).rejects.toThrow();
        } else if (mode === "cancel") {
            await response.body!.cancel();
        } else {
            const reader = response.body!.getReader();
            const reading = reader.read();
            abort.abort();
            await expect(reading).rejects.toThrow();
            reader.releaseLock();
        }
        expect(f.hooks.releases).toBe(releases + 1);
        expect(body.locked).toBe(false);
        if (["abort", "cancel"].includes(mode)) {
            expect(cancelled).toBe(1);
        }
    }
});

test("native host rejects unprepared aggregate resources and releases late authenticated leases after abort", async () => {
    const f = await sourceHostFixture();
    const handler = createSourceHostHandler({
        ...f.hostOptions,
        authenticateInvocation: async () => f.lease({ ...f.resource } as never),
    });
    expect((await handler(new Request("https://source.test/resource"))).status).toBe(503);
    expect(f.hooks.releases).toBe(1);
    const abort = new AbortController();
    let resume: () => void = () => {};
    const waiting = new Promise<void>((resolve) => {
        resume = resolve;
    });
    const late = createSourceHostHandler({
        ...f.hostOptions,
        authenticateInvocation: async () => {
            await waiting;
            return f.lease(f.resource);
        },
    });
    const response = late(new Request("https://source.test/resource", { signal: abort.signal }));
    abort.abort();
    resume();
    expect((await response).status).toBe(503);
    expect(f.hooks.releases).toBe(2);
});

test("a response arriving after abort is cancelled without waiting for its upstream hook", async () => {
    const f = await sourceHostFixture();
    let resume: (response: Response) => void = () => {};
    let entered: () => void = () => {};
    const started = new Promise<void>((resolve) => {
        entered = resolve;
    });
    const waiting = new Promise<Response>((resolve) => {
        resume = resolve;
    });
    const resource = createSourceHostResource({
        ...f.options,
        runtime: {
            ...f.runtime,
            fetch: async () => {
                entered();
                return waiting;
            },
        },
    });
    const handler = createSourceHostHandler({
        ...f.hostOptions,
        authenticateInvocation: async () => f.lease(resource),
    });
    const abort = new AbortController();
    const response = handler(new Request("https://source.test/resource", { signal: abort.signal }));
    await started;
    abort.abort();
    let cancelled = 0;
    resume(
        new Response(
            new ReadableStream({
                cancel: () => {
                    cancelled++;
                    return new Promise<void>(() => {});
                },
            }),
        ),
    );
    expect((await response).status).toBe(503);
    expect(cancelled).toBe(1);
    expect(f.hooks.releases).toBe(1);
});
