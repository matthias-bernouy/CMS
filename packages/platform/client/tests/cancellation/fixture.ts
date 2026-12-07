import { UlviaClient } from "@bernouy/ulvia-client";

export function cancellationFixture() {
    const started = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    let metadata = 0,
        invocations = 0;
    let metadataSignal: AbortSignal | undefined;
    const description = {
        contractId: "example/content",
        id: "read",
        definitionJson: JSON.stringify({
            id: "read",
            access: "public",
            behavior: { effect: "query", execution: "sync" },
            input: { type: "object", properties: {}, required: [] },
            output: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] },
            errors: [],
            bindings: [
                {
                    id: "http",
                    transport: "http",
                    method: "GET",
                    path: "/read",
                    response: { successStatuses: [200], contentTypes: ["application/json"], errorStatuses: {} },
                },
            ],
        }),
    };
    const client = new UlviaClient({
        origin: "https://site.test",
        token: () => `pat_${"a".repeat(43)}`,
        fetch: async (url, init) => {
            if (String(url).includes("/.cms/client/")) {
                metadata += 1;
                metadataSignal = init?.signal ?? undefined;
                started.resolve();
                await new Promise<void>((resolve, reject) => {
                    const aborted = () => reject(metadataSignal!.reason);
                    metadataSignal!.addEventListener("abort", aborted, { once: true });
                    gate.promise.then(resolve).finally(() => metadataSignal!.removeEventListener("abort", aborted));
                    if (metadataSignal!.aborted) {
                        aborted();
                    }
                });
                return Response.json({ items: [description], nextCursor: null });
            }
            init?.signal?.throwIfAborted();
            invocations += 1;
            return Response.json({ ok: true });
        },
    });
    return {
        client,
        started: started.promise,
        release: () => gate.resolve(),
        counts: () => ({ metadata, invocations }),
        signal: () => metadataSignal,
    };
}
