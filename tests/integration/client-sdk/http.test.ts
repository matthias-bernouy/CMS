import { expect, test } from "bun:test";
import { UlviaClient, UlviaClientError } from "@bernouy/ulvia-client";
import { clientFixture } from "./fixture";

test("HTTP SDK discovers exact schemas and invokes the real Gateway without MCP", async () => {
    const f = await clientFixture();
    try {
        const contracts = await f.client.contracts();
        expect(contracts.items).toMatchObject([{ contractId: "ulvia/catalog", capabilityCount: 1 }]);
        const results = await f.client.discover({ query: "item.list" });
        expect(results.items).toHaveLength(1);
        expect(results.items[0]).not.toHaveProperty("definitionJson");
        const description = await f.client.describe("ulvia/catalog", "item.list");
        expect(
            JSON.parse(description.definitionJson!).bindings.map((entry: { transport: string }) => entry.transport),
        ).toEqual(["http"]);
        for (const term of ["hello world", "é / 中文", "last"]) {
            expect(await f.client.invoke(description, { term })).toEqual({ items: [term] });
        }
        expect(f.calls()).toBe(3);
        await expect(f.client.invoke(description, { term: "x".repeat(51) })).rejects.toThrow();
        await expect(f.client.invoke(description, { unknown: true })).rejects.toThrow();
        expect(f.calls()).toBe(3);
    } finally {
        f.close();
    }
});

test("revoked, demoted and foreign PATs cannot use prepared schemas to gain authority", async () => {
    const left = await clientFixture();
    const right = await clientFixture();
    try {
        const description = await left.client.describe("ulvia/catalog", "item.list");
        const foreign = new UlviaClient({ origin: right.origin, token: () => left.owner.token });
        await expect(foreign.discover()).rejects.toMatchObject({ status: 401 });
        await expect(foreign.invoke(description)).rejects.toMatchObject({ status: 401 });
        left.demote();
        await expect(left.client.discover()).rejects.toMatchObject({ status: 403 });
        await expect(left.client.invoke(description)).rejects.toMatchObject({ status: 403 });
        await left.pats.revoke("administrator", left.owner.pat.id);
        await expect(left.client.invoke(description)).rejects.toMatchObject({ status: 401 });
        expect(left.calls()).toBe(0);
        expect(right.calls()).toBe(0);
    } finally {
        left.close();
        right.close();
    }
});

test("keyed writes require and forward an explicit key without automatic retries", async () => {
    const f = await clientFixture({
        behavior: { effect: "command", execution: "sync", sensitive: false, idempotency: "keyed" },
    });
    try {
        const description = await f.client.describe("ulvia/catalog", "item.list");
        await expect(f.client.invoke(description, { term: "write" })).rejects.toThrow("idempotency key");
        expect(f.calls()).toBe(0);
        const first = await f.client.invoke(description, { term: "write" }, { idempotencyKey: "write-1" });
        const repeated = await f.client.invoke(description, { term: "write" }, { idempotencyKey: "write-1" });
        expect(repeated).toEqual(first);
        expect(f.calls()).toBe(2);
        expect(f.keys).toEqual(["write-1", "write-1"]);
    } finally {
        f.close();
    }
});

test("binary results keep their actual stream and binary uploads use the declared binding", async () => {
    const download = await clientFixture({ binary: true });
    const upload = await clientFixture({ binaryInput: true });
    try {
        const description = await download.client.describe("ulvia/catalog", "item.list");
        await expect(download.client.invoke(description, { fileId: "capture" })).rejects.toThrow("download");
        const response = await download.client.download(description, { fileId: "capture" });
        expect(response.headers.get("content-type")).toBe("image/png");
        expect(await response.text()).toBe("image");
        expect(
            await upload.client.call(
                "ulvia/catalog",
                "item.list",
                { uploadId: "upload-1" },
                {
                    binary: new Blob(["uploaded"], { type: "text/plain" }),
                },
            ),
        ).toBeNull();
        expect(upload.calls()).toBe(1);
    } finally {
        download.close();
        upload.close();
    }
});

test("client resource bounds cancel response streams and errors preserve request evidence", async () => {
    let cancelled = false;
    const client = new UlviaClient({
        origin: "https://site.test",
        token: () => `pat_${"a".repeat(43)}`,
        maxResponseBytes: 16,
        fetch: async () =>
            new Response(
                new ReadableStream({
                    start(controller) {
                        controller.enqueue(new Uint8Array(32));
                    },
                    cancel() {
                        cancelled = true;
                    },
                }),
            ),
    });
    await expect(client.discover()).rejects.toMatchObject({ code: "response_too_large" });
    expect(cancelled).toBe(true);
    const refused = new UlviaClient({
        origin: "https://site.test",
        token: () => `pat_${"a".repeat(43)}`,
        fetch: async () =>
            Response.json(
                { error: { code: "REVISION_CONFLICT", retryable: false, output: { revision: 3 } } },
                { status: 409, headers: { "x-ulvia-request-id": "request-1" } },
            ),
    });
    await expect(refused.discover()).rejects.toMatchObject({
        code: "REVISION_CONFLICT",
        requestId: "request-1",
        output: { revision: 3 },
    });
    expect(new UlviaClientError("test", 400).message).not.toContain("pat_");
});

test("combined discovery validates flags and cannot disclose schemas to anonymous or demoted actors", async () => {
    const f = await clientFixture();
    try {
        expect((await f.client.search("item.list", { includeInput: true })).items[0]?.input?.properties).toHaveProperty(
            "term",
        );
        for (const suffix of [
            "?includeInput=1",
            "?includeInput=true&limit=6",
            "?includeInput=true&includeInput=false",
        ]) {
            const response = await fetch(f.origin + "/.cms/client/capabilities" + suffix, {
                headers: { authorization: `Bearer ${f.owner.token}` },
            });
            expect(response.status).toBe(400);
            expect(await response.text()).not.toContain('"properties"');
        }
        const anonymous = await fetch(f.origin + "/.cms/client/capabilities?includeInput=true&limit=3");
        expect(anonymous.status).toBe(401);
        expect(await anonymous.text()).not.toContain('"properties"');
        f.demote();
        await expect(f.client.search("item.list", { includeInput: true })).rejects.toMatchObject({ status: 403 });
        expect(f.calls()).toBe(0);
    } finally {
        f.close();
    }
});
