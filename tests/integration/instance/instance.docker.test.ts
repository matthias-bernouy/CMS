import { exercisePageDelivery, exerciseBasicPage } from "./page-delivery";
import { exerciseObservabilityClient } from "./observability-client";
import { exerciseRenderingResources } from "./providers/rendering-resources";
import { exerciseNamedSecretResolution } from "./providers/secret-resolution";
import { exerciseAuthenticationMaterial } from "./providers/authentication";
import { exerciseExecutionState } from "./providers/execution-state";
import { exerciseDelegationStore } from "./providers/delegation";
import { exerciseProviders } from "./providers/flow";
import { expect, test } from "bun:test";
import { exerciseObservability, verifyObservabilityPersistence } from "./observability";
import { docker, instanceContainers } from "./containers";
import { connectClient } from "./client";
import { exerciseCollections, exerciseContent, exerciseFiles } from "./collections";
import { exerciseDocumentation } from "./documentation/flow";

const images = {
    edge: process.env.ULVIA_INSTANCE_EDGE_DOCKER_IMAGE,
    provider: process.env.ULVIA_INSTANCE_PROVIDER_DOCKER_IMAGE,
};
const integration = Object.values(images).every(Boolean) ? test : test.skip;

integration(
    "real CMS authorizes a native SDK client with a PAT, publishes collections and files, and persists revocation",
    async () => {
        const f = await instanceContainers(images as Record<keyof typeof images, string>);
        let connection: Awaited<ReturnType<typeof connectClient>> | undefined;
        try {
            expect((await fetch(`${f.repositoryUrl}/mcp`, { method: "POST", body: "{}" })).status).toBe(404);
            expect((await fetch(`${f.cmsUrl}/.cms/mcp`, { method: "POST", body: "{}" })).status).toBe(404);
            expect(f.namedStatus).toBe("ready");
            await docker([
                "exec",
                f.providerName,
                "bun",
                "--no-macros",
                "run",
                "packages/runtimes/ulvia-provider-server/src/checkRetention.ts",
            ]);
            connection = await connectClient(f.cmsUrl, f.administrator);
            expect(
                connection.capabilities.some(
                    (tool) => tool.contractId === "ulvia/cms.installations" && tool.id === "select-contract",
                ),
            ).toBe(true);
            expect(connection.capabilities.some((tool) => tool.contractId === "ulvia/cms.forms")).toBe(false);
            await exerciseDocumentation(connection, f.cmsUrl);
            await exercisePageDelivery(connection, f.cmsUrl);
            await exerciseBasicPage(connection, f.cmsUrl);
            await exerciseDelegationStore(f.providerName, f.id);
            await exerciseExecutionState(f.providerName, f.id);
            await exerciseAuthenticationMaterial(f.providerName, f.id);
            await exerciseNamedSecretResolution(f.providerName, f.id);
            await exerciseRenderingResources(f.providerName, f.id);
            await exerciseProviders(f);
            const namespace = f.id.replaceAll("-", "");
            await connection.call("ulvia/cms.authoring", "configure-connection", { token: f.repository.pat.token });
            const repositoryConnection = await exerciseCollections(connection.call, namespace, f.providerName);
            const namespaces = await connection.call("ulvia/cms.authoring", "list-namespaces");
            expect(namespaces.items).toContainEqual(expect.objectContaining({ namespace, access: "owned" }));
            await exerciseContent(connection.call, f.cmsUrl);
            await exerciseFiles(connection.call, f.cmsUrl, connection.token);
            const logId = await exerciseObservability(await f.providerUrl(), f.instanceToken, f.namedToken, f.cmsUrl);
            await exerciseObservabilityClient(connection, logId);
            await f.restartProvider();
            await verifyObservabilityPersistence(await f.providerUrl(), f.instanceToken, logId);
            expect(await connection.call("ulvia/cms.authoring", "get-connection")).toEqual(repositoryConnection);
            expect((await connection.call("ulvia/cms.authoring", "list-namespaces")).items).toContainEqual(
                expect.objectContaining({ namespace, access: "owned" }),
            );
            await connection.revoke();
            await f.restartProvider();
            expect(
                (
                    await fetch(`${f.cmsUrl}/.cms/client/capabilities`, {
                        headers: { Authorization: `Bearer ${connection.token}` },
                    })
                ).status,
            ).toBe(401);
            for (const path of [
                "/.cms/mcp",
                "/.cms/oauth/register",
                "/.cms/oauth/token",
                "/.well-known/oauth-authorization-server",
            ]) {
                const response = await fetch(`${f.cmsUrl}${path}`, {
                    method: "POST",
                    headers: { Authorization: `Bearer ${connection.token}` },
                    body: "{}",
                });
                expect(response.status).toBe(404);
                await response.body?.cancel();
            }
        } catch (error) {
            throw new Error(`${String(error)}\n${await f.diagnostics()}`);
        } finally {
            await connection?.browser.close();
            await f.close();
        }
    },
    360_000,
);
