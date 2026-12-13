import { expect, test } from "bun:test";
import { AgentImageProvenance } from "../../../src/runtime/instances/composition/execution/agent/media/provenance";
test("PNG captions bind page revisions and viewports without borrowing another contract's capture", () => {
    const p = new AgentImageProvenance(),
        browser = "ulvia/browser",
        cms = "ulvia/cms.content";
    p.record(
        cms,
        "pages.capture",
        { id: "page", expectedRevision: 7, options: { width: 390, height: 1000, mode: "full-page" } },
        { captureId: "same-id" },
    );
    expect(JSON.parse(p.label(browser, "captures.image", { captureId: "same-id" })).evidence).toEqual({
        kind: "unmapped-capture",
    });
    expect(JSON.parse(p.label(cms, "captures.image", { captureId: "same-id" })).evidence).toMatchObject({
        kind: "cms-page",
        pageId: "page",
        revision: 7,
        viewport: { width: 390 },
        mode: "full-page",
    });
    for (let index = 0; index < 33; index++) {
        p.record(cms, "pages.capture", { id: `page-${index}`, options: {} }, { captureId: `capture-${index}` });
    }
    expect(p.label(cms, "captures.image", { captureId: "same-id" })).toContain("unmapped-capture");
});
