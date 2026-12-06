import { expect, test } from "bun:test";
import { MemoryProviderOperationStore, ProviderOperationExecutor } from "@bernouy/ulvia-provider";
import { RepositoryRequestError } from "@bernouy/repository/repository/publication";
import { authoringTransport } from "../transport";
import { publication } from "./history.fixture";

test("malformed persisted publication references fail closed without repairing the operation", async () => {
    const store = new MemoryProviderOperationStore();
    const invalid = publication(1, { input: { preparationId: 123, expectedDigest: "private-invalid-digest" } });
    await store.createOrGet(invalid);
    const operations = new ProviderOperationExecutor(store);
    const { call } = await authoringTransport({}, { operations });
    try {
        const response = await call("list-publication-operations", {});
        expect(response.status).toBe(503);
        expect(await response.text()).not.toContain("private-invalid-digest");
        expect(await store.get("default", invalid.id)).toEqual(invalid);
    } finally {
        await operations.stop();
    }
});

test.each(["invalid-preparation", ""])(
    "a failed operation remains discoverable when its accepted preparation reference is %j",
    async (preparationId) => {
        const store = new MemoryProviderOperationStore();
        const operations = new ProviderOperationExecutor(store);
        const { call } = await authoringTransport(
            {
                publish: async () => {
                    throw new RepositoryRequestError("REJECTED", "The preparation reference is invalid.");
                },
            },
            { operations },
        );
        const input = { preparationId, expectedDigest: "invalid-digest" };
        try {
            const accepted = await call("publish-collection-operation", input, {
                headers: { "idempotency-key": "invalid-reference" },
            });
            expect(accepted.status).toBe(202);
            const { operationId } = await accepted.json();
            await operations.stop();
            const listing = await call("list-publication-operations", {});
            expect(listing.status).toBe(200);
            expect((await listing.json()).items).toEqual([
                expect.objectContaining({ operationId, ...input, status: "failed", errorCode: "INVALID_INPUT" }),
            ]);
            const detail = await call("get-publication-operation", { operationId, ...input });
            expect(detail.status).toBe(200);
            expect(await detail.json()).toMatchObject({ status: "failed", errorCode: "INVALID_INPUT" });
            expect((await store.get("default", operationId))!.input).toEqual(input);
        } finally {
            await operations.stop();
        }
    },
);
