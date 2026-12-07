import { expect } from "bun:test";
import type { connectClient } from "../client";

export async function exerciseDocumentation(connection: Awaited<ReturnType<typeof connectClient>>, cmsUrl: string) {
    const capability = connection.capabilities.find((entry) => entry.id === "pages.create")!;
    const links = capability.docs;
    expect(links).toHaveLength(4);
    const reference = links.find((entry) => entry.path.endsWith("create-and-publish.md"))!;
    const search = await connection.call("ulvia/cms.installations", "documentation.search", {
        query: "Comment créer et vérifier une page avant publication ?",
        contractId: "ulvia/cms.content",
        capabilityId: "pages.create",
    });
    expect(["hybrid", "lexical"]).toContain(search.mode);
    expect(search.degraded).toBe(search.mode === "lexical");
    expect(search.results.length).toBeGreaterThan(0);
    expect(
        search.results.every(
            (item: { reference: { releaseDigest: string } }) =>
                item.reference.releaseDigest === reference.releaseDigest,
        ),
    ).toBe(true);
    const document = await connection.call("ulvia/cms.installations", "documentation.get", { reference });
    expect(document.content).toContain("## Verify and improve");
    expect(document.content).toContain("pages.get");
    expect(document.nextOffset).toBeNull();
    const guide = await connection.call("ulvia/cms.installations", "documentation.search", {
        query: "upload",
        contractId: "ulvia/cms.files",
    });
    expect(guide.results.length).toBeGreaterThan(0);
    const stale = await connection.attempt("ulvia/cms.installations", "documentation.get", {
        reference: { ...reference, releaseDigest: `sha256:${"0".repeat(64)}` },
    });
    expect(stale.kind).toBe("refusal");
    expect(stale.kind === "refusal" && stale.error.code).toBe("REVISION_CONFLICT");
    await expect(
        connection.call("ulvia/cms.installations", "documentation.get", { reference, siteId: "another-instance" }),
    ).rejects.toThrow();
    const created = await connection.call("ulvia/cms.content", "pages.create", {
        path: "/documentation-review",
        title: "Documentation review",
    });
    const updated = await connection.call("ulvia/cms.content", "pages.update", {
        id: created.id,
        expectedRevision: created.revision,
        title: "Verified documentation review",
    });
    const saved = await connection.call("ulvia/cms.content", "pages.get", { id: created.id });
    expect(saved.title).toBe(updated.title);
    expect(saved.visible).toBe(false);
    const conflict = await connection.attempt("ulvia/cms.content", "pages.update", {
        id: created.id,
        expectedRevision: created.revision,
        title: "Stale write",
    });
    expect(conflict.kind).toBe("refusal");
    expect(conflict.kind === "refusal" && conflict.error.code).toBe("REVISION_CONFLICT");
    expect((await connection.call("ulvia/cms.content", "pages.get", { id: created.id })).title).toBe(updated.title);
    const content = await connection.call("ulvia/cms.content", "pages.update", {
        id: created.id,
        expectedRevision: updated.revision,
        content:
            '<div cms-bloc="ulvia-dtest--smoke-kit--card"><h1 slot="content">Documentation flow verified</h1></div>',
    });
    const published = await connection.call("ulvia/cms.content", "pages.publish", {
        id: created.id,
        expectedRevision: content.revision,
        visible: true,
    });
    expect((await connection.call("ulvia/cms.content", "pages.get", { id: created.id })).visible).toBe(true);
    const publicPage = await connection.browser.newPage();
    try {
        for (const width of [375, 1280]) {
            await publicPage.setViewportSize({ width, height: 900 });
            const response = await publicPage.goto(`${cmsUrl}/documentation-review`);
            expect(response?.status()).toBe(200);
            expect(await publicPage.locator("h1").innerText()).toBe("Documentation flow verified");
            expect(await publicPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
                true,
            );
        }
    } finally {
        await publicPage.close();
    }
    await connection.call("ulvia/cms.content", "pages.publish", {
        id: created.id,
        expectedRevision: published.revision,
        visible: false,
    });
    return { reference, content: document.content, pageId: created.id };
}
