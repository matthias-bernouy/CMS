import { expect, test } from "bun:test";
import { SourceGatewayError } from "@bernouy/cms-gateway/source";
import { createSourceHttpHandler } from "@bernouy/cms-gateway/source/http";
import { executionFixture } from "../../../invocation/sources/execution/fixture";

test("native machine budget refusal uses retryable HTTP 429 for JSON and bodyless HEAD", async () => {
    const f = await executionFixture();
    const fetch = createSourceHttpHandler({
        scope: f.scope,
        routes: f.resolver,
        invoker: f.gateway(),
        authenticate: async () => {
            throw new SourceGatewayError("rate_limited", "Private budget details");
        },
    });
    const url = "https://cms.test/.cms/call/example/notes/available";
    const response = await fetch(new Request(url));
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ failure: { code: "rate_limited", retryable: true } });
    const head = await fetch(new Request(url, { method: "HEAD" }));
    expect(head.status).toBe(429);
    expect(head.body).toBeNull();
    expect(head.headers.get("x-ulvia-error-code")).toBe("rate_limited");
    expect(f.effects()).toBe(0);
});
