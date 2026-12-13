import { expect, test } from "bun:test";
import { validateRetainedGrants } from "../../../src/runtime/instances/composition/execution/agent/authority";
import type { RetainedAgentAuthority } from "../../../src/runtime/instances/composition/execution/agent/authority";
import { agentGateway } from "../../../src/runtime/instances/composition/execution/agent/gateway";
import { authorityFixture as fixture } from "./authority.fixture";
test("omitted grants inherit current user rights only on the exact new Agent release; explicit constraints remain narrower", async () => {
    const f = fixture();
    expect(JSON.parse(await f.authority.retain(f.context)).grants).toBeNull();
    expect(JSON.parse(await f.authority.retain(f.context, [])).grants).toEqual([]);
    f.version("1.1.0");
    expect(JSON.parse(await f.authority.retain(f.context)).grants).toEqual([]);
    const forged = JSON.parse(await f.authority.retain(f.context));
    forged.grants = null;
    expect(() => validateRetainedGrants(forged)).toThrow();
    delete forged.grants;
    expect(() => validateRetainedGrants(forged)).toThrow();
});
test("inherited capabilities still use fresh Gateway delegation and refuse revocation, changed rights and foreign instances before dispatch", async () => {
    const f = fixture();
    const contextJson = await f.authority.retain(f.context);
    const client = agentGateway({
        gateway: f.gateway,
        authority: f.authority,
        assertTask: () => f.authority.current(contextJson),
        contextJson,
        runId: "run",
        secret: async () => "private-server-token",
        signal: AbortSignal.timeout(10000),
        event: async () => {},
    });
    expect(await client.bridge("call", ["example/tools", "write", {}])).toEqual({ saved: true });
    f.revoke();
    await expect(client.bridge("call", ["example/tools", "write", {}])).rejects.toThrow();
    expect(f.dispatches()).toBe(1);
    const other = fixture();
    const retained = await other.authority.retain(other.context);
    other.changeRights();
    await expect(other.authority.current(retained)).rejects.toThrow();
    await expect(other.authority.retain({ ...other.context, siteId: "foreign" })).rejects.toThrow();
    await expect(
        other.authority.retain({
            ...other.context,
            invocation: { ...other.context.invocation!, instanceId: "foreign" },
        }),
    ).rejects.toThrow();
});
test("an explicitly restricted new run cannot perform a sensitive mutation without its exact grant", async () => {
    const f = fixture(),
        contextJson = await f.authority.retain(f.context, []);
    const client = agentGateway({
        gateway: f.gateway,
        authority: f.authority,
        assertTask: () => f.authority.current(contextJson),
        contextJson,
        runId: "run",
        secret: async () => "server-only",
        signal: AbortSignal.timeout(10000),
        event: async () => {},
    });
    await expect(client.bridge("call", ["example/tools", "write", {}])).rejects.toThrow("authority");
    expect(f.dispatches()).toBe(0);
    const malformed: RetainedAgentAuthority = JSON.parse(contextJson);
    delete (malformed as Partial<RetainedAgentAuthority>).grants;
    expect(() => validateRetainedGrants(malformed)).toThrow();
});

test("business errors leave reads and independent work available, and a lost keyed response keeps the original key", async () => {
    for (const mode of ["refused", "lost"] as const) {
        const f = fixture(),
            contextJson = await f.authority.retain(f.context),
            events: string[] = [];
        const client = agentGateway({
            gateway: f.gateway,
            authority: f.authority,
            assertTask: () => f.authority.current(contextJson),
            contextJson,
            runId: "run",
            secret: async () => "server-only",
            signal: AbortSignal.timeout(10000),
            event: async (type) => {
                events.push(type);
            },
        });
        const keys: unknown[] = [];
        const original = f.gateway.invoker.invoke;
        f.gateway.invoker.invoke = async (input) => {
            if (input.contractId === "example/tools" && input.capabilityId === "write") {
                keys.push(input.idempotencyKey);
            }
            return original(input);
        };
        f.response(mode);
        await expect(client.bridge("call", ["example/tools", "write", {}])).rejects.toThrow();
        expect(client.activity().unconfirmedCommands).toHaveLength(1);
        f.response("success");
        expect(await client.bridge("call", ["example/tools", "read", {}])).toEqual({ saved: true });
        expect(await client.bridge("call", ["example/tools", "write", { id: "independent" }])).toEqual({ saved: true });
        expect(await client.bridge("call", ["example/tools", "write", {}, { idempotencyKey: "replacement" }])).toEqual({
            saved: true,
        });
        expect(keys[2]).toBe(keys[0]);
        expect(keys[1]).not.toBe(keys[0]);
        expect(client.activity().unconfirmedCommands).toEqual([]);
        expect(f.dispatches()).toBe(4);
        f.revoke();
        await expect(client.bridge("call", ["example/tools", "read", {}])).rejects.toThrow();
        expect(f.dispatches()).toBe(4);
    }
});

test("a delegated binary image keeps its ticket until attachment completes and still releases it", async () => {
    const f = fixture(),
        contextJson = await f.authority.retain(f.context),
        events: string[] = [];
    f.gateway.delegations.close = async () => {
        events.push("ticket.closed");
    };
    f.gateway.invoker.invoke = async (input) => {
        if (input.contractId === "ulvia/cms.access") {
            return {
                kind: "success",
                requestId: "inspect",
                output: { state: "authenticated", subjectId: "human", administrator: true, authorizationRevision: 1 },
            };
        }
        if (input.contractId === "ulvia/llm") {
            return { kind: "success", requestId: "media", output: {} };
        }
        return {
            kind: "binary",
            requestId: "binary",
            contentType: "image/png",
            stream: new ReadableStream({
                async start(controller) {
                    await Bun.sleep(20);
                    controller.enqueue(new Uint8Array([137, 80, 78, 71]));
                    controller.close();
                },
            }),
        };
    };
    const client = agentGateway({
        gateway: f.gateway,
        authority: f.authority,
        assertTask: () => f.authority.current(contextJson),
        contextJson,
        runId: "binary-run",
        secret: async () => "server-only",
        signal: AbortSignal.timeout(10000),
        event: async (type) => {
            events.push(type);
        },
    });
    expect(await client.bridge("call", ["example/tools", "write", {}])).toMatchObject({ kind: "model-image" });
    expect(events.indexOf("image.attached")).toBeLessThan(events.indexOf("ticket.closed"));
    expect(await client.bridge("search", ["", {}])).toHaveProperty("items");
    await client.close();
});

test("lost non-idempotent commands refuse only their exact duplicate while reads and other writes continue", async () => {
    const f = fixture();
    const contextJson = await f.authority.retain(f.context);
    const client = agentGateway({
        gateway: f.gateway,
        authority: f.authority,
        assertTask: () => f.authority.current(contextJson),
        contextJson,
        runId: "non-keyed",
        secret: async () => "server-only",
        signal: AbortSignal.timeout(10000),
        event: async () => {},
    });
    f.response("lost");
    await expect(client.bridge("call", ["example/tools", "unkeyed", { b: 2, a: 1 }])).rejects.toThrow();
    f.response("success");
    await expect(client.bridge("call", ["example/tools", "unkeyed", { a: 1, b: 2 }])).rejects.toThrow(
        "not dispatched again",
    );
    expect(f.dispatches()).toBe(1);
    await client.bridge("call", ["example/tools", "read", {}]);
    await client.bridge("call", ["example/tools", "write", { id: "other" }]);
    expect(f.dispatches()).toBe(3);
    await client.close();
});
