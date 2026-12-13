import { workspacePanel } from "../../src/http/agents/workspace.asset.js";
import { archivePanel } from "../../src/http/agents/presentation/archive.asset.js";
import { expect, test, spyOn } from "bun:test";
import { canSend, resolveAgentProtocol } from "../../src/http/agents/permissions.asset.js";

test("the Studio discovers the actual catalogue id before selecting durable commands", async () => {
    for (const durable of [false, true]) {
        const reads = [];
        const fetch = spyOn(globalThis, "fetch").mockImplementation(async (input) => {
            const url = new URL(input);
            reads.push(url);
            const ids = [
                "conversations.list",
                ...(durable
                    ? ["runs.start", "workspaces.get", "feedback.create", "conversations.archive", "events.archived"]
                    : []),
            ];
            return Response.json({ items: ids.map((id) => ({ contractId: "ulvia/agents", id })) });
        });
        try {
            expect(await resolveAgentProtocol("/.cms/call/")).toEqual({
                path: "/.cms/call/ulvia/agents/agents/",
                durable,
                workspace: durable,
                diagnostics: durable,
                archive: durable,
            });
            expect(reads.map((url) => url.searchParams.get("contractId"))).toEqual(["ulvia/agents"]);
        } finally {
            fetch.mockRestore();
        }
    }
});

test("switching conversations disables sending until the selected revision has loaded", () => {
    const first = { id: "first", revision: 1, runs: [] };
    expect(canSend(undefined, undefined, false, false)).toBe(true);
    expect(canSend("first", first, false, false)).toBe(true);
    expect(canSend("second", first, false, false)).toBe(false);
    expect(canSend("second", undefined, false, false)).toBe(false);
    expect(canSend("first", first, false, true)).toBe(false);
    expect(canSend("first", first, true, false)).toBe(false);
    expect(canSend("first", { ...first, runs: [{ state: "paused", usageUncertain: true }] }, false, false)).toBe(false);
});

test("a delayed snapshot cannot populate a different conversation", async () => {
    const nodes = new Map();
    function node(id) {
        if (!nodes.has(id)) {
            nodes.set(id, {
                close() {},
                showModal() {},
                replaceChildren() {
                    this.content = [];
                },
                append(item) {
                    this.content.push(item);
                },
            });
        }
        return nodes.get(id);
    }
    const original = globalThis.document;
    try {
        globalThis.document = { querySelector: node, createElement: () => ({}) };
        const pending = Promise.withResolvers();
        const panel = archivePanel({
            call: async (name, input, query) => {
                expect([name, input.conversationId, query]).toEqual(["conversations.archive", "first", true]);
                return pending.promise;
            },
        });
        panel.update("first");
        const loading = node("#archives").onclick();
        panel.update("second");
        pending.resolve({
            window: { revision: 1, messages: [{ role: "user", text: "private" }], runs: [] },
            nextCursor: null,
        });
        await loading;
        expect(node("#archive-messages").content).toEqual([]);
    } finally {
        if (original === undefined) {
            delete globalThis.document;
        } else {
            globalThis.document = original;
        }
    }
});

test("a foreign catalogue entry cannot select the Agent Source", async () => {
    const fetch = spyOn(globalThis, "fetch").mockResolvedValue(
        Response.json({ items: [{ contractId: "other/agents", id: "conversations.list" }] }),
    );
    try {
        await expect(resolveAgentProtocol("/.cms/call/")).rejects.toThrow("No selected Agent Source");
        expect(fetch).toHaveBeenCalledTimes(1);
    } finally {
        fetch.mockRestore();
    }
});

test("workspace loading locks the composer immediately and shares the selected catalogue", async () => {
    const previous = globalThis.document;
    const nodes = new Map();
    globalThis.document = {
        querySelector(selector) {
            if (!nodes.has(selector)) {
                nodes.set(selector, {});
            }
            return nodes.get(selector);
        },
    };
    const interval = spyOn(globalThis, "setInterval").mockImplementation(() => 0);
    const locks = [];
    const calls = [];
    try {
        const conversation = { id: "current", runs: [] };
        const panel = workspacePanel({
            supportsWorkspace: () => true,
            current: () => ({ conversation, busy: false }),
            updated: () => locks.push(panel.locked()),
            call: async (name) => {
                calls.push(name);
                return { available: true, workspace: null };
            },
        });
        const pending = panel.refresh();
        expect(locks).toEqual([true]);
        await pending;
        expect(locks).toEqual([true, false]);
        expect(calls).toEqual(["workspaces.get"]);
    } finally {
        interval.mockRestore();
        globalThis.document = previous;
    }
});
