import { expect, test } from "bun:test";
import type { Collection, Db } from "mongodb";
import { MongoProviderOperationStore } from "../../../src/runtime/provider-operations/MongoProviderOperationStore";
import { listPublications } from "../../../src/runtime/provider-operations/listPublications";
import type { PublicationOperationDocument } from "../../../src/runtime/provider-operations/listPublications";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
test("Mongo publication history performs one scoped indexed query with bounded projection and lookahead", async () => {
    const calls: unknown[] = [];
    const indexes: unknown[] = [];
    const projected = [3, 2, 1].map((n) => ({
        _id: uuid(n),
        input: { preparationId: uuid(n + 10), expectedDigest: `sha256:${"a".repeat(64)}` },
        status: "failed",
        createdAt: "2026-12-06T00:00:00Z",
        updatedAt: "2026-12-06T00:00:01Z",
        errorCode: "CORE_UNAVAILABLE",
        get context() {
            throw new Error("must not hydrate worker context");
        },
        get result() {
            throw new Error("must not hydrate publication result");
        },
        get errorOutput() {
            throw new Error("must not hydrate failure payloads");
        },
    }));
    const collection = {
        find(filter: unknown, options: unknown) {
            calls.push({ filter, options });
            return {
                sort(order: unknown) {
                    calls.push({ order });
                    return {
                        limit(limit: number) {
                            calls.push({ limit });
                            return { toArray: async () => projected };
                        },
                    };
                },
            };
        },
        createIndex: async (keys: unknown, options: unknown) => {
            indexes.push({ keys, options });
        },
        dropIndex: async () => undefined,
    };
    const actor = { providerId: "ulvia/primary-provider", subjectId: "admin" };
    const store = new MongoProviderOperationStore({ collection: () => collection } as unknown as Db);
    await store.init();
    expect(indexes).toContainEqual({
        keys: { siteId: 1, contractId: 1, capabilityId: 1, "context.providerId": 1, "context.subjectId": 1, _id: -1 },
        options: { name: "provider_operation_author_history" },
    });
    const page = await store.listPublications("site-a", actor, uuid(4), 2);
    expect(page.items.map(({ operationId }) => operationId)).toEqual([uuid(3), uuid(2)]);
    expect(page.nextCursor).toBe(uuid(2));
    expect(calls).toEqual([
        {
            filter: {
                siteId: "site-a",
                contractId: "ulvia/cms.authoring",
                capabilityId: "publish-collection-operation",
                "context.providerId": actor.providerId,
                "context.subjectId": actor.subjectId,
                _id: { $lt: uuid(4) },
            },
            options: {
                projection: {
                    _id: 1,
                    "input.preparationId": 1,
                    "input.expectedDigest": 1,
                    status: 1,
                    createdAt: 1,
                    updatedAt: 1,
                    errorCode: 1,
                },
            },
        },
        { order: { _id: -1 } },
        { limit: 3 },
    ]);
    expect(Object.keys(page.items[0]!)).not.toContain("input");
});

test("the final and empty Mongo pages omit a cursor", async () => {
    const collection = {
        find: () => ({ sort: () => ({ limit: () => ({ toArray: async () => [] }) }) }),
    } as unknown as Collection<PublicationOperationDocument>;
    expect(
        await listPublications(collection, "site", { providerId: "provider", subjectId: "author" }, undefined, 1),
    ).toEqual({ items: [] });
});
