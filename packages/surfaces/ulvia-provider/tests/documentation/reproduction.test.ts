import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { CmsDocumentation } from "@bernouy/documentation";
import { CapabilityClientCatalogue } from "@bernouy/cms-gateway/client";
import { resourceName } from "@bernouy/ulvia-sources/language/protocol";
import { DefaultProviderCapabilityDispatcher } from "@bernouy/ulvia-provider";
import { mountInstallations } from "../execution/installations/mount";
import { officialContract, resolvedContract, invokeHttp, bootstrap } from "../execution/messages/fixtures";

test("a fresh HTTP client can discover the reproduction workflow and its exact selected guide", async () => {
    const authoring = await officialContract("ulvia/cms.authoring");
    const installations = await officialContract("ulvia/cms.installations");
    const documentation = new CmsDocumentation({
        resolve: async () => ({
            revision: "1",
            releases: [authoring, installations].map(({ release, digest }) => ({
                ...release,
                sourceId: release.contractId,
                digest,
            })),
        }),
        isCurrent: async () => true,
        read: async (reference) =>
            Bun.file(resolve(bootstrap, "sources", resourceName(reference.contractId), "docs", reference.path)),
    });
    const dispatcher = new DefaultProviderCapabilityDispatcher();
    await mountInstallations(dispatcher, { documentation });
    const catalogue = new CapabilityClientCatalogue({ contracts: async () => [authoring, installations] });
    const contract = await resolvedContract(installations.release.contractId);
    const actor = { siteId: "default", actor: { kind: "administrator" as const, subjectId: "admin" } };
    const prepare = (
        await catalogue.read({ contractId: authoring.release.contractId, capabilityId: "prepare-collection" }, actor)
    ).items[0]!;
    expect(JSON.stringify(prepare.docs)).toContain("site-reproduction.md");
    const reference = {
        contractId: authoring.release.contractId,
        releaseDigest: authoring.digest,
        path: "site-reproduction.md",
    };
    for (const query of ["reproduce this website", "clone this site", "recopier ce site"]) {
        const result = await invokeHttp(contract, dispatcher, "documentation.search", { query, limit: 5 });
        expect(result.status).toBe(200);
        expect(await result.json()).toMatchObject({
            results: expect.arrayContaining([expect.objectContaining({ reference })]),
        });
    }
    const result = await invokeHttp(contract, dispatcher, "documentation.get", { reference });
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({
        reference,
        content: expect.stringContaining("# Reproduce an existing site"),
        nextOffset: null,
    });
});
