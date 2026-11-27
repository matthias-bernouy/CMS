import { expect, test } from "bun:test";
import { collectionPreflight } from "repository/repository/authoring/preflight";
import type { CollectionPublisher } from "repository/repository/authoring/CollectionAuthoring";
import type { RepositoryFetch } from "repository/repository-http/getBytes";
import { sourceFixture } from "../../../../../../../tests/fixtures/repository/sourceBuild";

test("incomplete preflight distinguishes evidence budgets, invalid replies and opaque remote refusals", async () => {
    const f = await sourceFixture();
    try {
        for (const [response, explanation] of [
            [Response.json({ complete: false, digest: f.admission.digest }), "evidence budget"],
            [Response.json({ complete: true, digest: `sha256:${"0".repeat(64)}` }), "different candidate digest"],
            [
                Response.json(
                    { error: { code: "REJECTED", output: { message: "private remote detail" } } },
                    { status: 409 },
                ),
                "HTTP 409",
            ],
        ] as const) {
            const unused = async (): Promise<never> => {
                throw new Error("Unexpected mutation");
            };
            const publisher: CollectionPublisher & { request: RepositoryFetch } = {
                repositoryUrl: "https://repository.example",
                repositorySourceId: "repository",
                credential: async () => ({
                    origin: "https://repository.example",
                    repositoryId: "repository",
                    namespace: "publisher",
                    revision: 1,
                    resolveToken: async () => `pat_${"x".repeat(43)}`,
                }),
                connectionStatus: async () => ({
                    configured: true,
                    repositoryId: "repository",
                    repositoryUrl: "https://repository.example",
                }),
                configureConnection: unused,
                disconnectConnection: unused,
                claim: unused,
                listNamespaces: unused,
                request: async (url) =>
                    String(url).endsWith("v1/info")
                        ? Response.json({ protocol: "ulvia-repository/v1", repositoryId: "repository" })
                        : response,
            };
            const result = await collectionPreflight(publisher, f.admission);
            expect(result.state).toBe("incomplete");
            expect(result.reason).toContain(explanation);
            expect(result.reason).not.toContain("private remote detail");
        }
    } finally {
        await f.close();
    }
});
