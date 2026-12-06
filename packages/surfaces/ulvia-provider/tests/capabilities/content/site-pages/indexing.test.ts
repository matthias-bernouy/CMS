import { expect, test } from "bun:test";
import { capabilityToolName } from "@bernouy/cms-gateway/mcp";
import { sitePagesFixture, ADMIN, CONTRACT } from "./site-pages.fixture";

const toolName = (id: string) =>
    capabilityToolName(CONTRACT, `pages.${id}`, "mcp", `content_pages_${id.replaceAll("-", "_")}`);
test("MCP and HTTP expose revisioned indexing without changing publication", async () => {
    const f = await sitePagesFixture();
    const id = f.references.notFound!.pageId;
    const call = (action: string, input: Record<string, unknown>) => f.binding.call(toolName(action), { input }, ADMIN);
    const initial = await call("get", { id });
    expect(initial.structuredContent).toMatchObject({
        output: { id, revision: 1, indexing: { enabled: true, configured: false, dynamic: false } },
    });
    const saved = await call("update-indexing", { id, expectedRevision: 1, enabled: false });
    expect(saved.structuredContent).toEqual({
        output: { id, revision: 2, indexing: { enabled: false, configured: true, dynamic: false } },
    });
    expect((await f.repository.getPageById(id))!.visible).toBe(false);
    const response = await f.http(
        new Request(`https://site.test/.cms/call/ulvia/cms.content/pages/update-indexing`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ id, expectedRevision: 2, enabled: true }),
        }),
    );
    expect(response!.status).toBe(200);
    expect(await response!.json()).toMatchObject({ id, revision: 3, indexing: { enabled: true } });
    expect(
        (await call("update-indexing", { id, expectedRevision: 1, enabled: false })).structuredContent,
    ).toMatchObject({ error: { code: "REVISION_CONFLICT" } });
});

test("indexing rejects unauthorized actors, cross-instance requests, foreign Pages and malformed inputs without mutation", async () => {
    const f = await sitePagesFixture();
    const neighbour = await sitePagesFixture();
    const id = f.references.notFound!.pageId;
    const before = await f.repository.getPageById(id);
    for (const actor of [{ kind: "anonymous" }, { kind: "user", subjectId: "member" }] as const) {
        const result = await f.binding.call(
            toolName("update-indexing"),
            { input: { id, expectedRevision: 1, enabled: false } },
            { ...ADMIN, actor },
        );
        expect(result.isError).toBe(true);
    }
    expect(
        (
            await f.binding.call(
                toolName("update-indexing"),
                { input: { id, expectedRevision: 1, enabled: false } },
                { ...ADMIN, siteId: "other" },
            )
        ).isError,
    ).toBe(true);
    expect(f.dispatches()).toBe(0);
    for (const input of [
        { id, expectedRevision: 1, enabled: "false" },
        { id, expectedRevision: 1, enabled: null },
        { id, expectedRevision: 1, enabled: false, language: "fr" },
        { id, expectedRevision: 0, enabled: false },
        { id, expectedRevision: 1.5, enabled: false },
    ]) {
        expect((await f.binding.call(toolName("update-indexing"), { input }, ADMIN)).isError).toBe(true);
    }
    const foreign = await f.binding.call(
        toolName("update-indexing"),
        { input: { id: neighbour.references.notFound!.pageId, expectedRevision: 1, enabled: false } },
        ADMIN,
    );
    expect(foreign.structuredContent).toMatchObject({ error: { code: "NOT_FOUND" } });
    expect(await f.repository.getPageById(id)).toEqual(before);
    expect((await neighbour.repository.getPageById(neighbour.references.notFound!.pageId))!.indexing).toBeUndefined();
});
