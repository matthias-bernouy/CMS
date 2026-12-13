import { expect, test } from "bun:test";
import { sourceCallerFixture } from "./fixture";

test("Source caller captures input, claims, request metadata and options before asynchronous authority IO", async () => {
    const f = await sourceCallerFixture();
    const input = { nested: { value: "before" } };
    const options = {
        authority: "delegated" as const,
        requestContext: {
            headers: { accept: "application/json" },
            resource: { method: "GET" as const, url: "https://site.test/original" },
        },
    };
    const original = structuredClone(f.claims);
    f.claims = { ...f.claims, trace: { traceId: crypto.randomUUID(), spanId: f.claims.requestId } };
    const trace = f.claims.trace;
    const pending = f.caller.invoke({ sourceInvocation: f.claims }, "example/target", "read", input, options);
    input.nested.value = "after";
    options.requestContext.headers.accept = "text/html";
    options.requestContext.resource.url = "https://site.test/changed";
    Object.assign(f.claims, { source: { ...f.claims.source, sourceId: "foreign/source" } });
    await pending;
    expect(f.invoke.mock.calls[0]![0]).toMatchObject({
        input: { nested: { value: "before" } },
        requestContext: { headers: { accept: "application/json" }, resource: { url: "https://site.test/original" } },
        actor: { source: original.source },
        trace,
    });
});

test.each(["options", "requestContext", "body"])(
    "Source caller refuses %s getters without evaluating them",
    async (target) => {
        const f = await sourceCallerFixture();
        let reads = 0;
        const accessor = {
            get contentType() {
                reads++;
                return "application/octet-stream";
            },
        };
        const options = { authority: "source" };
        const value =
            target === "options"
                ? Object.defineProperty({ authority: "source" }, "metadataOnly", {
                      enumerable: true,
                      get() {
                          reads++;
                          return true;
                      },
                  })
                : target === "body"
                  ? { ...options, binaryBody: accessor }
                  : { ...options, requestContext: { headers: accessor } };
        await expect(
            f.caller.invoke({ sourceInvocation: f.claims }, "example/target", "read", {}, value as never),
        ).rejects.toThrow();
        expect(reads).toBe(0);
        expect(f.state).not.toHaveBeenCalled();
        expect(f.invoke).not.toHaveBeenCalled();
    },
);
