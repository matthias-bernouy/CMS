import { expect, spyOn, test } from "bun:test";
import { MemoryProviderOperationStore, ProviderOperationExecutor } from "@bernouy/ulvia-provider";
import { CapabilityMcpBinding, capabilityToolName } from "@bernouy/cms-gateway/mcp";
import { authoringTransport } from "../transport";
import { officialContract } from "../../../execution/messages/fixtures";
import { publication, uuid } from "./history.fixture";

// Signed receiver, official schema and durable read adapter all participate.
test("publication discovery filters author, Provider, instance and operation kind before pagination", async () => {
    const store = new MemoryProviderOperationStore();
    const operations = new ProviderOperationExecutor(store);
    for (let n = 1; n <= 6; n += 1) {
        await store.createOrGet(publication(n));
    }
    await store.createOrGet(publication(101, { siteId: "foreign" }));
    await store.createOrGet(publication(102, { context: { ...publication(102).context, subjectId: "other" } }));
    await store.createOrGet(
        publication(103, { context: { ...publication(103).context, providerId: "ulvia/other-provider" } }),
    );
    await store.createOrGet(
        publication(104, { contractId: "ulvia/cms.installations", capabilityId: "apply-collection-upgrade" }),
    );
    const { call } = await authoringTransport({}, { operations });
    try {
        const ids: string[] = [];
        let cursor: string | undefined;
        do {
            const response = await call("list-publication-operations", { limit: 2, ...(cursor ? { cursor } : {}) });
            expect(response.status).toBe(200);
            const page = await response.json();
            expect(page.items).toHaveLength(2);
            for (const item of page.items) {
                expect(Object.keys(item).sort()).toEqual(
                    [
                        "operationId",
                        "preparationId",
                        "expectedDigest",
                        "status",
                        "createdAt",
                        "updatedAt",
                        "errorCode",
                    ].sort(),
                );
                ids.push(item.operationId);
            }
            expect(JSON.stringify(page)).not.toContain("private");
            cursor = page.nextCursor;
        } while (cursor);
        expect(ids).toEqual([6, 5, 4, 3, 2, 1].map(uuid));
        const foreign = await call("list-publication-operations", { limit: 100 }, { claims: { subjectId: "other" } });
        expect((await foreign.json()).items.map((item: { operationId: string }) => item.operationId)).toEqual([
            uuid(102),
        ]);
        const empty = await call("list-publication-operations", { cursor: uuid(1) });
        expect(await empty.json()).toEqual({ items: [] });
    } finally {
        await operations.stop();
    }
});

test("MCP exposes the publication list and returns exact references for its existing detail operation", async () => {
    const store = new MemoryProviderOperationStore();
    const item = publication(1, {
        errorOutput: {
            message: "Retry the exact publication",
            publicationState: "unknown",
            preparationId: uuid(2001),
            digest: `sha256:${"a".repeat(64)}`,
        },
    });
    await store.createOrGet(item);
    const operations = new ProviderOperationExecutor(store);
    const { call } = await authoringTransport({}, { operations });
    const binding = new CapabilityMcpBinding({
        contracts: async () => [await officialContract("ulvia/cms.authoring")],
        invoker: {
            invoke: async ({ capabilityId, input }) => {
                const response = await call(capabilityId, input as Record<string, unknown>);
                expect(response.status).toBe(200);
                return { kind: "success", requestId: crypto.randomUUID(), output: await response.json() };
            },
        },
    });
    try {
        const context = { siteId: "default", actor: { kind: "administrator" as const, subjectId: "admin" } };
        const name = capabilityToolName(
            "ulvia/cms.authoring",
            "list-publication-operations",
            "mcp",
            "authoring_list_publication_operations",
        );
        expect((await binding.list(context)).tools.some((tool) => tool.name === name)).toBe(true);
        const result = await binding.call(name, { input: {} }, context);
        const page = result.structuredContent!.output as {
            items: { operationId: string; preparationId: string; expectedDigest: string }[];
        };
        const { operationId, preparationId, expectedDigest } = page.items[0]!;
        const detail = await call("get-publication-operation", { operationId, preparationId, expectedDigest });
        expect(await detail.json()).toMatchObject({
            status: "failed",
            errorOutput: { publicationState: "unknown", preparationId, digest: expectedDigest },
        });
        expect(
            (
                await call(
                    "get-publication-operation",
                    { operationId, preparationId, expectedDigest },
                    { claims: { subjectId: "other" } },
                )
            ).status,
        ).toBe(422);
    } finally {
        await operations.stop();
    }
});

test("invalid pagination and missing or revoked authority refuse before history storage reads", async () => {
    const store = new MemoryProviderOperationStore();
    const read = spyOn(store, "listPublications");
    const operations = new ProviderOperationExecutor(store);
    let administrator = false;
    const { call } = await authoringTransport({}, { operations, administrator: async () => administrator });
    try {
        expect((await call("list-publication-operations", {})).status).toBe(403);
        administrator = true;
        for (const input of [
            { limit: 0 },
            { limit: 101 },
            { limit: 1.5 },
            { cursor: "../foreign" },
            { siteId: "foreign" },
            { subjectId: "other" },
        ]) {
            expect((await call("list-publication-operations", input)).status).not.toBe(200);
        }
        expect((await call("list-publication-operations", {}, { authenticated: false })).status).toBe(401);
        expect((await call("list-publication-operations", {}, { claims: { actorKind: "user" } })).status).toBe(403);
        expect((await call("list-publication-operations", {}, { claims: { instanceId: "foreign" } })).status).toBe(401);
        expect(read).not.toHaveBeenCalled();
    } finally {
        await operations.stop();
    }
});

test("all durable states are listed and unrelated persisted payloads never enter summaries", async () => {
    const store = new MemoryProviderOperationStore();
    const states = ["queued", "running", "succeeded", "failed"] as const;
    for (const [index, status] of states.entries()) {
        await store.createOrGet(publication(index + 1, { status, result: { privateBody: "x".repeat(100_000) } }));
    }
    const operations = new ProviderOperationExecutor(store);
    const { call } = await authoringTransport({}, { operations });
    try {
        const response = await call("list-publication-operations", { limit: 100 });
        expect(response.status).toBe(200);
        const page = await response.json();
        expect(page.items.map((item: { status: string }) => item.status)).toEqual([...states].reverse());
        expect(JSON.stringify(page).length).toBeLessThan(2048);
        expect(JSON.stringify(page)).not.toContain("privateBody");
    } finally {
        await operations.stop();
    }
});
