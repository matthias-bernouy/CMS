import { expect, test } from "bun:test";
import { mcpContainers, docker } from "../containers";
import { connectBrowser } from "../oauth";
import { invoke } from "../documentation/scenarios/client";
import { sourceSnapshot } from "../../../../packages/runtimes/ulvia-provider-server/tests/stores/repository/authoring/fixture";
import { availabilityPreload } from "./availability-preload";

const enabled = process.env.ULVIA_RUN_PUBLICATION_AVAILABILITY === "1" ? test : test.skip;
enabled(
    "real MCP resumes the same Repository operation after a status outage and Provider restart",
    async () => {
        const images = {
            edge: process.env.ULVIA_MCP_EDGE_DOCKER_IMAGE!,
            provider: process.env.ULVIA_MCP_PROVIDER_DOCKER_IMAGE!,
        };
        if (!images.edge || !images.provider) {
            throw new Error("Availability journey requires exact candidate images");
        }
        const stack = await mcpContainers(images, undefined, availabilityPreload);
        let connection: Awaited<ReturnType<typeof connectBrowser>> | undefined;
        const counters = async () =>
            JSON.parse(
                (await docker(["exec", stack.providerName, "cat", "/var/lib/cms/files/.availability-test.json"]))
                    .stdout,
            ) as { builds: number; failedPolls: number };
        try {
            connection = await connectBrowser(stack.cmsUrl, stack.administrator);
            const call = (capability: string, input: Record<string, unknown> = {}) =>
                connection!.call("ulvia/cms.authoring", capability, input);
            await call("configure-connection", { token: stack.repository.pat.token });
            await call("claim-namespace", { namespace: "availability.test" });
            const prepared = await call("prepare-collection", {
                sourceJson: sourceSnapshot("1.0.0", "availability.test"),
            });
            expect(prepared.valid).toBe(true);
            const input = { preparationId: prepared.preparationId, expectedDigest: prepared.digest };
            const interrupted = await invoke(connection, "ulvia/cms.authoring", "publish-collection", input);
            expect(interrupted.isError).toBe(true);
            expect(interrupted.structuredContent.error).toMatchObject({
                code: "CORE_UNAVAILABLE",
                output: {
                    preparationId: prepared.preparationId,
                    digest: prepared.digest,
                    publicationState: "unknown",
                    repositoryFailure: { reason: "http", status: 503, phase: "source build status" },
                },
            });
            expect(await counters()).toEqual({ builds: 1, failedPolls: 7 });
            await stack.restartProvider(0);
            expect(await call("publish-collection", input)).toMatchObject({ added: true, digest: prepared.digest });
            expect(await counters()).toEqual({ builds: 1, failedPolls: 7 });
            expect(
                await call("get-collection-sources", {
                    namespace: "availability.test",
                    collectionId: "availability.test/sample",
                    version: "1.0.0",
                }),
            ).toMatchObject({ releaseDigest: prepared.digest });
            expect(await call("publish-collection", input)).toMatchObject({ added: false, digest: prepared.digest });
            expect(await counters()).toEqual({ builds: 1, failedPolls: 7 });
            await call("claim-namespace", { namespace: "delayed.test" });
            const delayed = await call("prepare-collection", { sourceJson: sourceSnapshot("1.0.0", "delayed.test") });
            const startedAt = performance.now();
            expect(
                await call("publish-collection", {
                    preparationId: delayed.preparationId,
                    expectedDigest: delayed.digest,
                }),
            ).toMatchObject({ added: true, digest: delayed.digest });
            expect(performance.now() - startedAt).toBeGreaterThanOrEqual(16_000);
            expect(
                await call("get-collection-sources", {
                    namespace: "delayed.test",
                    collectionId: "delayed.test/sample",
                    version: "1.0.0",
                }),
            ).toMatchObject({ releaseDigest: delayed.digest });
        } catch (cause) {
            throw new Error(`${String(cause)}\n${await stack.diagnostics()}`, { cause });
        } finally {
            await connection?.browser.close();
            await stack.close();
        }
    },
    240_000,
);
