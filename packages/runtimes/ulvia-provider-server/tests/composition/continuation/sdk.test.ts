import { expect, test } from "bun:test";
import { authorityFixture } from "../workspaces/authority.fixture";
import { agentGateway } from "../../../src/runtime/instances/composition/execution/agent/gateway";
import { isAgentRootInvocation } from "../../../src/runtime/instances/composition/execution/agent/invocation";
import { GatewayError } from "@bernouy/cms-gateway";
import { WorkspaceBridgeRefusal } from "@bernouy/sandbox/worker";
test("missing SDK identities expose safe pre-dispatch diagnostics while real rights and uncertainty remain fenced", async () => {
    const f = authorityFixture();
    f.version("2.0.0");
    f.context.invocation!.capabilityId = "runs.start";
    const resolve = f.gateway.invoker.resolveContract.bind(f.gateway.invoker);
    f.gateway.invoker.resolveContract = async (input) => {
        if (input.contractId === "missing/contract") {
            throw new GatewayError("not_selected", "sensitive resolver detail");
        }
        return resolve(input);
    };
    const contextJson = await f.authority.retain(f.context);
    const client = agentGateway({
        gateway: f.gateway,
        authority: f.authority,
        assertTask: () => f.authority.current(contextJson),
        contextJson,
        runId: "catalogue-refusal",
        secret: async () => "server-only",
        signal: AbortSignal.timeout(10000),
        event: async () => {},
    });
    for (const [method, contract] of [
        ["call", "example/tools"],
        ["describe", "example/tools"],
        ["help", "example/tools"],
        ["call", "missing/contract"],
    ]) {
        let error: unknown;
        try {
            await client.bridge(method!, [contract, "invented-alias", {}]);
        } catch (failure) {
            error = failure;
        }
        expect(error).toBeInstanceOf(WorkspaceBridgeRefusal);
        expect((error as Error).message).toContain("No capability was dispatched.");
        expect((error as Error).message).toContain("invented-alias");
        expect((error as Error).message).not.toContain("sensitive resolver detail");
    }
    expect(f.dispatches()).toBe(0);
    expect(await client.bridge("search", ["", {}])).toHaveProperty("items");
    expect(client.activity().sdkValidationErrors).toHaveLength(4);
    await client.bridge("call", ["example/tools", "write", {}]);
    expect(f.dispatches()).toBe(1);
    f.revoke();
    await expect(client.bridge("call", ["example/tools", "invented-alias", {}])).rejects.toThrow();
    expect(f.dispatches()).toBe(1);
});
test.each(["2.0.0", "2.2.0"])(
    "durable SDK %s calls pass the legacy 80-call ceiling and still recheck current rights",
    async (version) => {
        const f = authorityFixture();
        f.version(version);
        f.context.invocation!.capabilityId = "runs.start";
        const now = Date.now();
        expect(
            isAgentRootInvocation(
                { ...f.context, delegation: { ticket: "a".repeat(32), expiresAt: now + 10000 } },
                "site",
                "instance",
                "local",
                now,
            ),
        ).toBe(true);
        const contextJson = await f.authority.retain(f.context);
        const client = agentGateway({
            gateway: f.gateway,
            authority: f.authority,
            assertTask: () => f.authority.current(contextJson),
            contextJson,
            runId: "long-run",
            secret: async () => "server-only",
            signal: AbortSignal.timeout(10000),
            event: async () => {},
        });
        for (let index = 0; index < 150; index++) {
            await client.bridge("call", ["example/tools", "write", {}]);
        }
        expect(f.dispatches()).toBe(150);
        expect(client.activity().sdkCallsRemaining).toBeNull();
        f.revoke();
        await expect(client.bridge("call", ["example/tools", "write", {}])).rejects.toThrow();
        expect(f.dispatches()).toBe(150);
    },
);

test("retired Browser identities refuse before dispatch and remain unavailable without preventing independent work", async () => {
    const f = authorityFixture();
    f.version("2.0.0");
    f.context.invocation!.capabilityId = "runs.start";
    const contextJson = await f.authority.retain(f.context);
    const client = agentGateway({
        gateway: f.gateway,
        authority: f.authority,
        assertTask: () => f.authority.current(contextJson),
        contextJson,
        runId: "resumed-run",
        secret: async () => "server-only",
        signal: AbortSignal.timeout(10000),
        event: async () => {},
    });
    await expect(client.bridge("call", ["ulvia/browser", "sessions.close", { sessionId: "retired" }])).rejects.toThrow(
        "not_selected",
    );
    expect(f.dispatches()).toBe(0);
    expect(await client.bridge("search", ["", {}])).toHaveProperty("items");
    expect(client.activity().sdkValidationErrors.at(-1)?.message).toContain("No capability was dispatched");
    await client.bridge("call", ["example/tools", "read", {}]);
    expect(f.dispatches()).toBe(1);
});

test("invalid input returns the admitted schema to the guest without exposing raw transport errors", async () => {
    const { GatewayError } = await import("@bernouy/cms-gateway");
    const f = authorityFixture();
    f.version("2.0.0");
    f.context.invocation!.capabilityId = "runs.start";
    const original = f.gateway.invoker.invoke.bind(f.gateway.invoker);
    f.gateway.invoker.invoke = async (input) => {
        if (input.contractId === "example/tools") {
            throw new GatewayError("invalid_input", "PRIVATE_TRANSPORT_DIAGNOSTIC");
        }
        return original(input);
    };
    const contextJson = await f.authority.retain(f.context);
    const client = agentGateway({
        gateway: f.gateway,
        authority: f.authority,
        assertTask: async () => {},
        contextJson,
        runId: "invalid-input",
        secret: async () => "server-only",
        signal: AbortSignal.timeout(10000),
        event: async () => {},
    });
    try {
        await client.bridge("call", ["example/tools", "write", { wrongField: "private input" }]);
        throw new Error("Expected refusal");
    } catch (error) {
        expect(String(error)).toContain("Input rejected before dispatch");
        expect(String(error)).toContain("exact input schema");
        expect(String(error)).not.toContain("PRIVATE_TRANSPORT_DIAGNOSTIC");
        expect(String(error)).not.toContain("private input");
    }
    expect(await client.bridge("search", ["", {}])).toHaveProperty("items");
    expect(f.dispatches()).toBe(0);
});

test("declared refusals expose actual diagnostics and allow inspection across contracts and versions", async () => {
    for (const [version, contract, reason] of [
        ["2.0.1", "ulvia/cms.installations", "ALREADY_INSTALLED"],
        ["2.0.1", "ulvia/cms.installations", "RECOVERY_REQUIRED"],
        ["2.0.2", "ulvia/cms.installations", "ALREADY_INSTALLED"],
        ["2.0.1", "example/tools", "ALREADY_INSTALLED"],
    ] as const) {
        const f = authorityFixture();
        f.version("2.0.0");
        f.toolVersion(version);
        f.context.invocation!.capabilityId = "runs.start";
        const original = f.gateway.invoker.invoke.bind(f.gateway.invoker);
        f.gateway.invoker.invoke = async (input) =>
            input.capabilityId === "install-collection"
                ? {
                      kind: "declared-error",
                      errorCode: "INVALID_STATE",
                      output: { reason, message: "Use the reviewed upgrade workflow" },
                      retryable: false,
                  }
                : original(input);
        const contextJson = await f.authority.retain(f.context),
            client = agentGateway({
                gateway: f.gateway,
                authority: f.authority,
                assertTask: async () => {},
                contextJson,
                runId: "install-refusal",
                secret: async () => "server-only",
                signal: AbortSignal.timeout(10000),
                event: async () => {},
            });
        await expect(client.bridge("call", [contract, "install-collection", {}])).rejects.toThrow();
        expect(client.activity().recentRefusals.at(-1)?.diagnostic).toContain(reason);
        expect(await client.bridge("call", ["example/tools", "read", {}])).toEqual({ saved: true });
    }
});

test("pre-queue Authoring publication refusal stays a correctable tool result without uncertain CMS state", async () => {
    const f = authorityFixture();
    f.version("2.1.0");
    f.toolVersion("2.0.1");
    f.context.invocation!.capabilityId = "runs.start";
    const resolve = f.gateway.invoker.resolveContract.bind(f.gateway.invoker);
    f.gateway.invoker.resolveContract = async (input) => {
        const value = await resolve(input);
        if (input.contractId !== "ulvia/cms.authoring") {
            return value;
        }
        return {
            ...value,
            release: {
                ...value.release,
                capabilities: [{ ...value.release.capabilities[0]!, id: "publish-collection-operation" }],
            },
        };
    };
    const contextJson = await f.authority.retain(f.context),
        events: string[] = [];
    const client = agentGateway({
        gateway: f.gateway,
        authority: f.authority,
        assertTask: () => f.authority.current(contextJson),
        contextJson,
        runId: "publication-refusal",
        secret: async () => "server-only",
        signal: AbortSignal.timeout(10000),
        event: async (type) => {
            events.push(type);
        },
    });
    f.response("refused", "FORBIDDEN");
    await expect(
        client.bridge("call", ["ulvia/cms.authoring", "publish-collection-operation", {}]),
    ).rejects.toBeInstanceOf(WorkspaceBridgeRefusal);
    expect(await client.bridge("search", ["", {}])).toHaveProperty("items");
    expect(events).toContain("capability.refused");
    expect(events).not.toContain("capability.failed");
    f.response("success");
    await client.bridge("call", ["example/tools", "write", {}]);
    expect(f.dispatches()).toBe(2);
});
