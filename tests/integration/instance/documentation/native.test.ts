import { expect, test } from "bun:test";
import { documentationProcesses } from "./native";
import { connectClient } from "../client";
import { exerciseDocumentation } from "./flow";
import { exerciseFiles } from "../collections";

const integration = process.env.ULVIA_RUN_DOCUMENTATION_NATIVE === "1" ? test : test.skip;

integration(
    "real native Mongo, Repository, Provider, Edge and browser SDK preserve documentation and authorization across restart",
    async () => {
        const f = await documentationProcesses();
        let connection: Awaited<ReturnType<typeof connectClient>> | undefined;
        try {
            connection = await connectClient(f.cmsUrl, f.administrator, {
                executablePath: process.env.ULVIA_DOCUMENTATION_CHROMIUM,
            });
            expect(
                connection.capabilities.some(
                    (tool) => tool.contractId === "ulvia/cms.installations" && tool.id === "select-contract",
                ),
            ).toBe(true);
            expect(connection.capabilities.some((tool) => tool.contractId === "ulvia/cms.forms")).toBe(false);
            await f.waitForDocumentation();
            const found = await connection.call("ulvia/cms.installations", "repository.search", {
                query: "ulvia/cms.content",
                kinds: ["contract"],
            });
            expect(found.partial).toBe(false);
            expect(found.results[0]?.reference.id).toBe("ulvia/cms.content");
            const inspected = await connection.call("ulvia/cms.installations", "repository.get", {
                repositoryId: found.results[0].repositoryId,
                reference: found.results[0].reference,
            });
            expect(inspected.reference).toEqual(found.results[0].reference);
            expect(inspected.content).toContain('"kind": "contract"');
            const result = await exerciseDocumentation(connection, f.cmsUrl);
            await exerciseFiles(connection.call, f.cmsUrl, connection.token);
            await f.restartProvider();
            await f.waitForDocumentation();
            const document = await connection.call("ulvia/cms.installations", "documentation.get", {
                reference: result.reference,
            });
            expect(document.content).toBe(result.content);
            const search = await connection.call("ulvia/cms.installations", "documentation.search", {
                query: "How do I verify a page before publication?",
                contractId: "ulvia/cms.content",
            });
            expect(
                search.results.some(
                    (item: { reference: { path: string } }) => item.reference.path === "pages/verify.md",
                ),
            ).toBe(true);
            console.log("Documentation retrieval after Provider restart:", search.mode);
            expect((await connection.call("ulvia/cms.content", "pages.get", { id: result.pageId })).title).toBe(
                "Verified documentation review",
            );
            await connection.revoke();
            expect(
                (
                    await fetch(`${f.cmsUrl}/.cms/client/capabilities`, {
                        headers: { Authorization: `Bearer ${connection.token}` },
                    })
                ).status,
            ).toBe(401);
        } catch (error) {
            throw new Error(`${String(error)}\n${await f.diagnostics()}`);
        } finally {
            await connection?.browser.close();
            await f.close();
            expect(f.processOutcomes().filter((outcome) => outcome.nativeCrash)).toEqual([]);
        }
    },
    240_000,
);
