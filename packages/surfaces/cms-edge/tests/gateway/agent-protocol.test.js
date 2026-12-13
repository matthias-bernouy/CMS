import { archivePanel } from "../../src/http/agents/presentation/archive.asset.js";
import { expect, test, spyOn } from "bun:test";
import { canSend, resolveAgentProtocol } from "../../src/http/agents/permissions.asset.js";

test("the Studio discovers the actual catalogue id before selecting durable commands", async () => {
    for (const durable of [false, true]) {
        const reads = [];
        const fetch = spyOn(globalThis, "fetch").mockImplementation(async (input) => {
            const url = new URL(input);
            reads.push(url);
            const id = url.searchParams.get("capabilityId");
            return Response.json({
                items: id
                    ? [{ contractId: "ulvia/agents", id }]
                    : [
                          { id: "conversations.list" },
                          ...(durable
                              ? [
                                    { id: "runs.start" },
                                    { id: "feedback.create" },
                                    { id: "conversations.archive" },
                                    { id: "events.archived" },
                                ]
                              : []),
                      ],
            });
        });
        try {
            expect(await resolveAgentProtocol("/.cms/call/")).toEqual({
                path: "/.cms/call/ulvia/agents/agents/",
                durable,
                diagnostics: durable,
                archive: durable,
            });
            expect(reads.map((url) => url.searchParams.get("capabilityId"))).toEqual(["conversations.list", null]);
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
