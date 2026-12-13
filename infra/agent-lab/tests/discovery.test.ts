import { expect, test } from "bun:test";
import type { CapabilitySummary, CallOptions } from "@bernouy/ulvia-client";
import { instanceBridge } from "../backend/bridge/instance";
import { checkScope } from "../backend/policy";

function fixture(effect: "query" | "command" = "query") {
    const calls: unknown[][] = [];
    const pending: boolean[] = [];
    let authorizations = 0;
    let aborted = false;
    let failure: unknown;
    const description: CapabilitySummary = {
        contractId: "example/custom",
        id: "resources.anything",
        contractName: "Custom",
        version: "1.0.0",
        releaseDigest: "digest",
        description: "Installed capability",
        access: "administrator",
        behavior: { effect, execution: "sync" },
        docs: [],
    };
    const bridge = instanceBridge(
        {
            async search(query, options) {
                calls.push(["search", query, options]);
                return { items: [], nextCursor: "next" };
            },
            async discover(input) {
                calls.push(["discover", input]);
                return { catalogueDigest: "digest", items: [], nextCursor: null };
            },
            async contracts(input) {
                calls.push(["contracts", input]);
                return { catalogueDigest: "digest", items: [], nextCursor: null };
            },
            async describe(contract, capability) {
                calls.push(["describe", contract, capability]);
                return { ...description, contractId: contract, id: capability };
            },
            async help(contract, capability) {
                calls.push(["help", contract, capability]);
                return {
                    contractId: contract,
                    id: capability,
                    description: "",
                    input: {},
                    behavior: description.behavior,
                    output: { type: "object", fields: [], shape: undefined, shapeOmitted: undefined },
                    errors: [],
                    docs: [],
                };
            },
            async invoke<T>(
                metadata: CapabilitySummary,
                input: Readonly<Record<string, unknown>>,
                options?: CallOptions,
            ) {
                calls.push(["invoke", metadata.contractId, metadata.id, input, options?.idempotencyKey]);
                if (failure) {
                    throw failure;
                }
                return { id: "result" } as T;
            },
        },
        {
            async authorize() {
                authorizations++;
                if (failure === "revoked") {
                    throw new Error("revoked");
                }
            },
            async event() {},
            async pending(value) {
                pending.push(value);
            },
            abort() {
                aborted = true;
            },
        },
        new AbortController().signal,
    );
    return {
        bridge,
        calls,
        pending,
        fail(value: unknown) {
            failure = value;
        },
        authorized: () => authorizations,
        aborted: () => aborted,
    };
}
test("instance discovery forwards task queries, pagination, signatures and arbitrary installed contracts", async () => {
    const f = fixture();
    expect(await f.bridge("search", ["create page", { includeInput: true, cursor: "cursor" }])).toEqual({
        items: [],
        nextCursor: "next",
    });
    await f.bridge("help", ["example/custom", "resources.anything"]);
    await f.bridge("call", ["example/custom", "resources.anything", { id: "any-resource" }]);
    expect(f.calls[0]).toEqual(["search", "create page", { includeInput: true, cursor: "cursor" }]);
    expect(f.calls.some((call) => call[0] === "invoke" && call[1] === "example/custom")).toBe(true);
    expect(f.authorized()).toBe(1);
    expect(f.pending).toEqual([]);
});
test("documentation helpers use the same discovered capability invocation", async () => {
    const f = fixture();
    await f.bridge("searchDocumentation", [{ query: "author a page" }]);
    await f.bridge("readDocumentation", [{ reference: "guide", offset: 0 }]);
    expect(f.calls.filter((call) => call[0] === "invoke").map((call) => call[2])).toEqual([
        "documentation.search",
        "documentation.get",
    ]);
});
test("command behavior comes from metadata and records intent before invocation", async () => {
    const f = fixture("command");
    await f.bridge("call", ["example/custom", "resources.anything", {}, { idempotencyKey: "task-1" }]);
    expect(f.pending).toEqual([true, false]);
    expect(f.calls.at(-1)?.at(-1)).toBe("task-1");
});
test("revoked authority refuses invocation after discovery without business mutation", async () => {
    const f = fixture("command");
    f.fail("revoked");
    await expect(f.bridge("call", ["example/custom", "resources.anything", {}])).rejects.toThrow("revoked");
    expect(f.calls.some((call) => call[0] === "invoke")).toBe(false);
    expect(f.pending).toEqual([]);
});
test("lost command response remains uncertain, including a network TypeError", async () => {
    const f = fixture("command");
    f.fail(new TypeError("network response lost"));
    await expect(f.bridge("call", ["example/custom", "resources.anything", {}])).rejects.toThrow("lost");
    expect(f.pending).toEqual([true]);
    expect(f.aborted()).toBe(true);
});
test("a post-submission HTTP error cannot clear intent or admit another command", async () => {
    for (const status of [400, 401, 403, 404, 409, 422, 429, 500]) {
        const f = fixture("command");
        f.fail(Object.assign(new Error("Effect is not established by status"), { status }));
        await expect(f.bridge("call", ["example/custom", "resources.anything", {}])).rejects.toThrow("status");
        expect(f.pending).toEqual([true]);
        expect(f.aborted()).toBe(true);
        await expect(f.bridge("call", ["example/custom", "resources.anything", {}])).rejects.toThrow("reconciliation");
        expect(f.calls.filter((call) => call[0] === "invoke")).toHaveLength(1);
    }
});
test("a query error neither invents a mutation nor fences later discovery", async () => {
    const f = fixture("query");
    f.fail(Object.assign(new Error("query refused"), { status: 409 }));
    await expect(f.bridge("call", ["example/custom", "resources.anything", {}])).rejects.toThrow("query refused");
    expect(f.pending).toEqual([]);
    expect(f.aborted()).toBe(false);
    expect(await f.bridge("contracts", [])).toHaveProperty("items");
});
test("SDK bridge rejects actor/transport overrides, unknown methods and unbounded discovery", async () => {
    const f = fixture("command");
    for (const options of [{ origin: "https://foreign.example" }, { token: "forged" }, { actor: "administrator" }]) {
        await expect(f.bridge("call", ["example/custom", "resources.anything", {}, options])).rejects.toThrow(
            "idempotencyKey",
        );
    }
    await expect(f.bridge("search", ["query", { limit: 21 }])).rejects.toThrow("1..20");
    await expect(f.bridge("constructor", [])).rejects.toThrow("Unknown SDK");
    expect(f.calls).toEqual([]);
    expect(() => checkScope({ mode: "instance" })).not.toThrow();
    expect(() => checkScope({ mode: "instance", origin: "foreign" } as never)).toThrow();
});
