import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { CapabilityClientCatalogue } from "@bernouy/cms-gateway/client";
import { CmsDocumentation } from "@bernouy/documentation";
import { DefaultProviderCapabilityDispatcher } from "@bernouy/ulvia-provider";
import { resourceName } from "@bernouy/ulvia-sources/language/protocol";
import { mountInstallations } from "../execution/installations/mount";
import { officialContract, resolvedContract, invokeHttp, bootstrap } from "../execution/messages/fixtures";

test("HTTP discovery and documentation preserve exact references, lazy reads and refusal without reads", async () => {
    const admission = await officialContract("ulvia/cms.installations");
    let reads = 0;
    const documentation = new CmsDocumentation({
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
    await mountInstallations(dispatcher, { documentation });
    const contract = await resolvedContract(admission.release.contractId);
    const catalogue = new CapabilityClientCatalogue({ contracts: async () => [admission] });
    const actor = { siteId: "default", actor: { kind: "administrator" as const, subjectId: "admin" } };
    const metadata = await catalogue.read(
        { contractId: admission.release.contractId, capabilityId: "documentation.search" },
        actor,
    );
    expect(metadata.items[0]!.docs.map(({ path }) => path)).toEqual(["overview.md", "discovery/documentation.md"]);
    expect(reads).toBe(0);
    const search = await invokeHttp(contract, dispatcher, "documentation.search", { query: "documentation.search" });
    expect(search.status).toBe(200);
    const output = await search.json();
    expect(output).toMatchObject({ mode: "lexical", degraded: true });
    expect(output.results.length).toBeGreaterThan(0);
    const reference = output.results[0].reference;
    expect(reference.releaseDigest).toBe(admission.digest);
    const detail = await invokeHttp(contract, dispatcher, "documentation.get", { reference });
    expect(detail.status).toBe(200);
    expect(await detail.json()).toMatchObject({ reference, content: expect.stringContaining("# ") });
    const before = reads;
    const stale = await invokeHttp(contract, dispatcher, "documentation.get", {
        reference: { ...reference, releaseDigest: `sha256:${"0".repeat(64)}` },
    });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({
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
    const guide = guides.find(({ reference }) => reference.path === "working-with-ulvia.md")!;
    expect(guide.reference).toEqual({
        contractId: admission.release.contractId,
        releaseDigest: admission.digest,
        path: "working-with-ulvia.md",
    });
    const introduction = await invokeHttp(contract, dispatcher, "documentation.get", { reference: guide.reference });
    expect(introduction.status).toBe(200);
    expect(await introduction.json()).toMatchObject({
        reference: guide.reference,
        content: expect.stringContaining("# Working with Ulvia"),
        nextOffset: null,
    });
});
