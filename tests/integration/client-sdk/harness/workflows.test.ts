import { expect, test } from "bun:test";
import { scoreWorkflow } from "../../../../infra/client-agent/workflows/score";
import type { Workflow } from "../../../../infra/client-agent/workflows/prepare";
import type { Session } from "../../../../infra/client-agent/fixture/session";
import type { Trace } from "../../../../infra/client-agent/fixture/score";
const answer = (result: unknown) => ({ status: "completed", resultJson: JSON.stringify(result) });
test("file audit rejects fabricated totals, missing pagination and collateral mutations", async () => {
    const file = { fileId: "one", name: "file", size: 12, mimeType: "text/plain", visibility: "private" };
    const workflow: Workflow = {
        name: "files-audit",
        pages: [],
        prompt: "",
        expected: { files: 1 },
        files: { before: [], after: [file] },
    };
    const session = { client: { call: async () => ({ items: [file] }) } } as unknown as Session;
    const traces: Trace[] = Array.from({ length: 4 }, () => ({
        path: "/workspace.get",
        method: "GET",
        status: 200,
        bytes: 1,
        durationMs: 1,
        listLimit: 5,
        fileIds: ["one"],
    }));
    expect((await scoreWorkflow(session, workflow, answer({ files: 1 }), traces)).passed).toBe(true);
    expect((await scoreWorkflow(session, workflow, answer({ files: 99 }), traces)).passed).toBe(false);
    expect(
        (
            await scoreWorkflow(
                session,
                workflow,
                answer({ files: 1 }),
                traces.map((t) => ({ ...t, fileIds: [] })),
            )
        ).failures,
    ).toContain("file_pagination_not_observed");
    const changed = {
        client: { call: async () => ({ items: [{ ...file, visibility: "public" }] }) },
    } as unknown as Session;
    expect((await scoreWorkflow(changed, workflow, answer({ files: 1 }), traces)).failures).toContain("files_changed");
});
test("conditional edits must preserve skipped revisions and verify actual saved output", async () => {
    const before = {
        id: "one",
        path: "/one",
        title: " Red ",
        description: "",
        content: "keep",
        visible: false,
        revision: 1,
    };
    const workflow: Workflow = { name: "conditional", pages: [before], prompt: "", expected: { updated: 1 } };
    const saved = { ...before, description: "Conditionally reviewed", revision: 2 };
    const session = { client: { call: async () => saved } } as unknown as Session;
    expect((await scoreWorkflow(session, workflow, answer({ updated: 1 }), [])).failures).toContain(
        "page_readback_missing",
    );
    const trace: Trace = {
        path: "/pages/get",
        method: "QUERY",
        status: 200,
        bytes: 1,
        durationMs: 1,
        pageId: "one",
        pageRevision: 2,
    };
    expect((await scoreWorkflow(session, workflow, answer({ updated: 1 }), [trace])).passed).toBe(true);
    workflow.pages = [{ ...before, description: "Keep existing" }];
    expect((await scoreWorkflow(session, workflow, answer({ updated: 1 }), [trace])).failures).toContain(
        "incorrect_or_collateral_page_change",
    );
});
test("a reported guide list cannot pass without complete actual guide reads", async () => {
    const workflow: Workflow = { name: "cross-guides", pages: [], prompt: "", expected: {} };
    expect((await scoreWorkflow({} as Session, workflow, answer({ guides: [] }), [])).failures).toContain(
        "cross_contract_guides_incomplete",
    );
});
