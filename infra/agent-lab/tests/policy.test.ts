import { draftBridge } from "../backend/bridge/draft";
import { expect, test } from "bun:test";
import { authorizeCall, checkScope, verifyUpdate } from "../backend/policy";
import { validateFiles } from "../isolation/checkpoint";
import { Store } from "../backend/store";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page, Scope, Run } from "../backend/types";

const scope: Scope = { pageId: "target", fields: ["description"] };
const before: Page = {
    id: "target",
    title: "Preserved",
    description: "Old",
    content: "",
    visible: false,
    revision: 3,
    path: "/target",
    tags: [],
};
const update = { id: "target", expectedRevision: 3, description: "New" };
test("task scope permits an observed draft edit and independent read-back", () => {
    expect(() => authorizeCall(scope, "ulvia/cms.content", "pages.update", update, before)).not.toThrow();
    expect(() => verifyUpdate(before, { ...before, description: "New", revision: 4 }, update)).not.toThrow();
});
test("a page ID and capability grant cannot expand into another page or publication", () => {
    for (const [contract, capability, input] of [
        ["ulvia/cms.content", "pages.update", { ...update, id: "neighbour" }],
        ["ulvia/cms.content", "pages.publish", { id: "target", visible: true }],
        ["ulvia/cms.hosting", "instances.disable", { id: "target" }],
    ] as const) {
        expect(() => authorizeCall(scope, contract, capability, input, before)).toThrow();
    }
});
test("field restrictions reject collateral content and actor input", () => {
    expect(() =>
        authorizeCall(scope, "ulvia/cms.content", "pages.update", { ...update, content: "Unrequested" }, before),
    ).toThrow();
    expect(() =>
        authorizeCall(
            scope,
            "ulvia/cms.content",
            "pages.update",
            { ...update, actor: { kind: "administrator" } },
            before,
        ),
    ).toThrow();
    expect(before.title).toBe("Preserved");
});
test("read-before-write, revision and draft checks are mandatory", () => {
    expect(() => authorizeCall(scope, "ulvia/cms.content", "pages.update", update)).toThrow();
    expect(() =>
        authorizeCall(scope, "ulvia/cms.content", "pages.update", { ...update, expectedRevision: 2 }, before),
    ).toThrow();
    expect(() =>
        authorizeCall(scope, "ulvia/cms.content", "pages.update", update, { ...before, visible: true }),
    ).toThrow();
    expect(() =>
        authorizeCall({ ...scope, fields: [] }, "ulvia/cms.content", "pages.update", update, before),
    ).toThrow();
});
test("read-back detects collateral mutation even if an update claims success", () => {
    expect(() =>
        verifyUpdate(before, { ...before, title: "Collateral", description: "New", revision: 4 }, update),
    ).toThrow();
});
test("checkpoint paths and volume cannot escape or exhaust host persistence", () => {
    expect(validateFiles([{ path: "report.txt", content: "SGVsbG8=" }])).toHaveLength(1);
    for (const path of ["../escape", "/etc/passwd", "safe/../../escape", "a//b", "a/./b"]) {
        expect(() => validateFiles([{ path, content: "" }])).toThrow();
    }
    expect(() =>
        validateFiles(Array.from({ length: 65 }, (_, index) => ({ path: `file-${index}`, content: "" }))),
    ).toThrow();
    expect(() => checkScope({ ...scope, fields: ["description", "description"] })).toThrow();
});
test("conversation ownership survives restart and uncertain work is never replayed", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-agent-store-"));
    try {
        const store = new Store(root);
        await store.load();
        const run: Run = {
            id: "run",
            state: "running",
            pendingMutation: true,
            steps: 1,
            events: [],
            usage: { input: 0, output: 0 },
        };
        await store.update(() => {
            store.state.conversations.push({
                id: "conversation",
                owner: "alice",
                title: "Private",
                scope,
                messages: [],
                runs: [run],
                createdAt: new Date().toISOString(),
            });
        });
        expect(() => store.owned("conversation", "bob")).toThrow();
        const reopened = new Store(root);
        await reopened.load();
        expect(reopened.owned("conversation", "alice").runs[0]?.state).toBe("uncertain");
        expect(reopened.owned("conversation", "alice").runs[0]?.pendingMutation).toBe(true);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test("draft errors retain uncertain intent even when the response is HTTP 409", async () => {
    const controller = new AbortController();
    const run: Run = {
        id: "uncertain",
        state: "running",
        steps: 0,
        events: [],
        usage: { input: 0, output: 0 },
        pendingMutation: false,
    };
    let page = structuredClone(before);
    let writes = 0;
    const bridge = draftBridge(
        {
            help: async () => {
                throw new Error("Not used");
            },
            call: async <T>(_contract: string, capability: string) => {
                if (capability === "pages.get") {
                    return structuredClone(page) as T;
                }
                writes++;
                page = { ...page, description: "New", revision: 4 };
                throw Object.assign(new Error("Effect uncertain"), { status: 409 });
            },
        },
        scope,
        run,
        async (mutate) => {
            mutate();
        },
        async () => {},
        controller.signal,
        () => controller.abort(),
    );
    await bridge("call", ["ulvia/cms.content", "pages.get", { id: "target" }]);
    await expect(bridge("call", ["ulvia/cms.content", "pages.update", update])).rejects.toThrow("uncertain");
    expect(run.pendingMutation).toBe(true);
    expect(controller.signal.aborted).toBe(true);
    expect(page.description).toBe("New");
    await expect(bridge("call", ["ulvia/cms.content", "pages.update", update])).rejects.toThrow();
    expect(writes).toBe(1);
});
