import { expect, test } from "bun:test";
import { CollectionPublicationBuildError, RepositoryRequestError } from "@bernouy/repository/repository/publication";
import { NamespaceAccessError } from "@bernouy/repository/repository/authoring";
import { MemoryProviderOperationStore, ProviderOperationExecutor } from "@bernouy/ulvia-provider";
import { authoringTransport } from "../transport";

const input = { preparationId: crypto.randomUUID(), expectedDigest: `sha256:${"a".repeat(64)}` };

test("synchronous and durable authoring refusals preserve build diagnostics and safe journal reasons", async () => {
    const store = new MemoryProviderOperationStore();
    const observations: unknown[] = [];
    const operations = new ProviderOperationExecutor(store, undefined, {
        onFailure: (observation) => observations.push(observation),
    });
    const publicationDiagnostic = {
        code: "build_mismatch" as const,
        expectedDigest: input.expectedDigest,
        actualDigest: `sha256:${"b".repeat(64)}`,
    };
    const { call } = await authoringTransport(
        {
            publish: async () => {
                throw new CollectionPublicationBuildError(publicationDiagnostic, new Error("private storage path"));
            },
        },
        { operations },
    );
    try {
        const synchronous = await call("publish-collection", input);
        expect(synchronous.status).toBe(422);
        const sync = (await synchronous.json()).error;
        expect(sync).toMatchObject({ code: "INVALID_INPUT", output: { publicationDiagnostic } });
        expect(sync.output.message).toContain("Compare the compiler versions");
        const accepted = await call("publish-collection-operation", input, {
            headers: { "idempotency-key": "build-refused" },
        });
        expect(accepted.status).toBe(202);
        const { operationId } = await accepted.json();
        await operations.stop();
        const response = await call("get-publication-operation", { ...input, operationId });
        const failed = await response.json();
        expect(failed).toMatchObject({ status: "failed", errorCode: "INVALID_INPUT", errorOutput: sync.output });
        expect(JSON.stringify(failed)).not.toContain("private storage path");
        expect(observations).toContainEqual(
            expect.objectContaining({ reason: "collection.publication.build_mismatch" }),
        );
        expect(
            (await call("get-publication-operation", { ...input, operationId }, { claims: { subjectId: "other" } }))
                .status,
        ).toBe(422);
        expect(
            (
                await call(
                    "get-publication-operation",
                    { ...input, operationId },
                    { claims: { instanceId: "instance-b" } },
                )
            ).status,
        ).toBe(401);
    } finally {
        await operations.stop();
    }
});

test.each([
    new RepositoryRequestError("REJECTED", "Prepared collection sources changed. Prepare again before publishing."),
    new NamespaceAccessError("Repository connection is not configured"),
])("expected authoring refusals retain their corrective message", async (error) => {
    const { call } = await authoringTransport({
        publish: async () => {
            throw error;
        },
    });
    const response = await call("publish-collection", input);
    expect(response.status).toBe(422);
    expect((await response.json()).error.output.message).toBe(error.message);
});

test("Repository unavailability is retryable instead of being misclassified as invalid input", async () => {
    const { call } = await authoringTransport({
        publish: async () => {
            throw new RepositoryRequestError("CORE_UNAVAILABLE", "Repository source verification is unavailable");
        },
    });
    const response = await call("publish-collection", input);
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("CORE_UNAVAILABLE");
});
