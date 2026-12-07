import { expect, test } from "bun:test";
import { ClientHttp, UlviaClientError } from "../src/core/http";

const http = () => new ClientHttp({ origin: "https://site.test", token: () => `pat_${"a".repeat(43)}` });

test.each([
    [401, "<html>Unauthorized</html>"],
    [503, "Upstream unavailable"],
    [502, '{"error":'],
])("non-JSON HTTP %s preserves status and request identity without exposing the body", async (status, body) => {
    const response = new Response(body, { status, headers: { "x-ulvia-request-id": "request-123" } });
    await expect(http().json(response)).rejects.toMatchObject({
        code: "http_error",
        status,
        requestId: "request-123",
        retryable: false,
    });
});

test("a malformed success is a protocol failure, while valid and empty error envelopes keep their meaning", async () => {
    await expect(
        http().json(new Response("not JSON", { headers: { "x-ulvia-request-id": "success-123" } })),
    ).rejects.toMatchObject({ code: "invalid_json_response", status: 200, requestId: "success-123" });
    await expect(
        http().json(
            Response.json(
                {
                    error: { code: "CONFLICT", retryable: true, output: { revision: 3 } },
                },
                { status: 409 },
            ),
        ),
    ).rejects.toMatchObject({
        code: "CONFLICT",
        status: 409,
        retryable: true,
        output: { revision: 3 },
    });
    await expect(http().json(new Response(null, { status: 401 }))).rejects.toBeInstanceOf(UlviaClientError);
    expect(await http().json(new Response(null, { status: 204 }))).toBe(null);
});

test("non-JSON error handling retains the response byte bound and releases the stream", async () => {
    const client = new ClientHttp({
        origin: "https://site.test",
        token: () => `pat_${"a".repeat(43)}`,
        maxResponseBytes: 8,
    });
    const response = new Response("too much content", { status: 503 });
    await expect(client.json(response)).rejects.toMatchObject({ code: "response_too_large", status: 503 });
    expect(response.body?.locked).toBe(false);
});
