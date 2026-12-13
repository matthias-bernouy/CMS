import { mountInstallations } from "../execution/installations/mount";
import { resourceName } from "@bernouy/ulvia-sources/language/protocol";
import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { CmsDocumentation } from "@bernouy/documentation";
import { CapabilityClientCatalogue } from "@bernouy/cms-gateway/client";
import { compileProviderRoutes } from "@bernouy/cms-gateway/provider/server";
import { NOOP_LOGGER } from "@bernouy/logging";
import { DefaultProviderCapabilityDispatcher } from "@bernouy/ulvia-provider";
import { createProviderContractRelay } from "../../src/transport/aggregate/relay";
import { officialContract, resolvedContract, invokeHttp, bootstrap } from "../execution/messages/fixtures";

test("HTTP exposes exact selected documentation with discoverable lightweight references", async () => {
    const admission = await officialContract("ulvia/cms.installations");
    let reads = 0;
    const service = new CmsDocumentation({
        resolve: async () => ({
            revision: "1",
            releases: [{ ...admission.release, sourceId: admission.release.contractId, digest: admission.digest }],
        }),
        isCurrent: async () => true,
        read: async (reference) => {
            reads++;
            return Bun.file(resolve(bootstrap, "sources", resourceName(reference.contractId), "docs", reference.path));
        },
    });
    const dispatcher = new DefaultProviderCapabilityDispatcher();
    await mountInstallations(dispatcher, { documentation: service });
    const contract = await resolvedContract(admission.release.contractId);
    const catalogue = new CapabilityClientCatalogue({ contracts: async () => [admission] });
    const actor = { siteId: "default", actor: { kind: "administrator" as const, subjectId: "admin" } };
    const search = (
        await catalogue.read({ contractId: admission.release.contractId, capabilityId: "documentation.search" }, actor)
    ).items[0]!;
    expect(search.docs.map(({ path }) => path)).toEqual(["overview.md", "discovery/documentation.md"]);
    expect(reads).toBe(0);
    const response = await invokeHttp(contract, dispatcher, "documentation.search", { query: "documentation.search" });
    expect(response.status).toBe(200);
    const output = await response.json();
    expect(output).toMatchObject({ mode: "lexical", degraded: true });
    expect(output.results.length).toBeGreaterThan(0);
    const reference = output.results[0].reference;
    expect(reference.releaseDigest).toBe(admission.digest);
    const result = await invokeHttp(contract, dispatcher, "documentation.get", { reference });
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({ reference, content: expect.stringContaining("# ") });
    const before = reads;
    const invalid = await invokeHttp(contract, dispatcher, "documentation.get", {
        reference: { ...reference, releaseDigest: `sha256:${"0".repeat(64)}` },
    });
    expect(invalid.status).toBe(409);
    expect(await invalid.json()).toMatchObject({
        error: { code: "REVISION_CONFLICT", output: { message: expect.any(String) } },
    });
    expect(reads).toBe(before);
    const injected = await invokeHttp(contract, dispatcher, "documentation.search", {
        query: "docs",
        siteId: "another-instance",
    });
    expect([400, 422]).toContain(injected.status);
    expect(reads).toBe(before);
    const onboarding = await invokeHttp(contract, dispatcher, "documentation.search", {
        query: "Working with Ulvia",
        contractId: admission.release.contractId,
        limit: 10,
    });
    expect(onboarding.status).toBe(200);
    const guides = (await onboarding.json()).results as {
        reference: { contractId: string; releaseDigest: string; path: string };
    }[];
    const guide = guides.find((item) => item.reference.path === "working-with-ulvia.md");
    expect(guide?.reference).toEqual({
        contractId: admission.release.contractId,
        releaseDigest: admission.digest,
        path: "working-with-ulvia.md",
    });
    const introduction = await invokeHttp(contract, dispatcher, "documentation.get", { reference: guide!.reference });
    expect(introduction.status).toBe(200);
    expect(await introduction.json()).toMatchObject({
        reference: guide!.reference,
        content: expect.stringContaining("# Working with Ulvia"),
        nextOffset: null,
    });
});

test("a live authorization refusal cannot read or index documentation", async () => {
    let resolutions = 0;
    const service = new CmsDocumentation({
        resolve: async () => {
            resolutions++;
            return { revision: "1", releases: [] };
        },
        read: async () => null,
        isCurrent: async () => true,
    });
    const dispatcher = new DefaultProviderCapabilityDispatcher();
    await mountInstallations(dispatcher, { documentation: service });
    const contract = await resolvedContract("ulvia/cms.installations");
    const routes = compileProviderRoutes([contract]);
    const route = routes.find((entry) => entry.capability.id === "documentation.search")!;
    const relay = createProviderContractRelay(
        routes,
        dispatcher,
        { siteId: "default", providerId: "ulvia/primary-provider" },
        NOOP_LOGGER,
        async () => false,
    );
    const requestId = crypto.randomUUID();
    const response = await relay(
        new Request(`https://provider.test${route.capability.binding.path}`, {
            method: "QUERY",
            headers: { "content-type": "application/json", "x-ulvia-request-id": requestId },
            body: JSON.stringify({ query: "docs" }),
        }),
        {
            version: 1,
            requestId,
            instanceId: "instance-a",
            contractId: contract.release.contractId,
            contractVersion: contract.release.version,
            capabilityId: "documentation.search",
            issuedAt: 0,
            expiresAt: 9999999999,
        },
    );
    expect(response?.status).toBe(403);
    expect(resolutions).toBe(0);
});
