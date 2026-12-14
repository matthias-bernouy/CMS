import { expect, test } from "bun:test";
import { providerCredentialFingerprint } from "@bernouy/cms-gateway/access/providers";
import type { ExecutionGateway } from "../../../src/runtime/instances/composition/execution/access/sources";
import { providerWorkspaceBridge } from "../../../src/runtime/instances/composition/execution/access/providerBridge";
import { persistentAgentWorkspace } from "../../../src/runtime/instances/composition/execution/agent/workspace";
import type { WorkspaceExecutionBridge } from "../../../src/runtime/instances/composition/execution/agent/workspace";
import type { AgentRecord } from "@bernouy/agents";
import { SystemCapabilityRefusal } from "../../../src/runtime/instances/composition/execution/agent/state/calls";
test("generic workspace SDK uses only the source Provider and rechecks authority without human delegation", async () => {
    let enabled = true,
        dispatches = 0;
    const token = "fixture-provider-credential-that-never-enters-the-guest";
    const gateway = {
        siteId: "site",
        selectedIds: async () => ["example/tools"],
        ownerRoute: async (siteId: string, key: string) =>
            siteId === "site" && key === "source" && enabled ? {} : null,
        machine: async () => ({
            kind: "source",
            source: { sourceId: "example/machine", version: "1.0.0", digest: "sha256:" + "c".repeat(64) },
            installationId: "source",
            credentialFingerprint: providerCredentialFingerprint(token),
        }),
        invoker: {
            resolveContract: async () => ({
                expectedTarget: { installationId: "tools", requested: { sourceId: "example/tools", version: "1.0.0" } },
                digest: `sha256:${"a".repeat(64)}`,
                release: {
                    contractId: "example/tools",
                    version: "1.0.0",
                    name: "Tools",
                    capabilities: [
                        {
                            id: "write",
                            access: "admin",
                            behavior: { effect: "command", idempotency: "keyed" },
                            bindings: [{ transport: "http", method: "POST", path: "/write" }],
                            input: {},
                            output: {},
                        },
                    ],
                },
            }),
            invoke: async (value: Record<string, unknown>) => {
                dispatches++;
                expect(value.actor).toEqual({
                    kind: "source",
                    source: { sourceId: "example/machine", version: "1.0.0", digest: "sha256:" + "c".repeat(64) },
                    installationId: "source",
                    credentialFingerprint: providerCredentialFingerprint(token),
                });
                expect(value.expectedTarget).toMatchObject({ installationId: "tools" });
                expect(value.delegationTicket).toBeUndefined();
                expect(value.idempotencyKey).toBe("own-key");
                return { kind: "success", output: { saved: true } };
            },
        },
    } as unknown as ExecutionGateway;
    const bridge = providerWorkspaceBridge({
        gateway,
        instanceId: "instance",
        owner: JSON.stringify(["instance", "site", "source"]),
    });
    expect(
        await bridge.call(
            "call",
            ["example/tools", "write", {}, { idempotencyKey: "own-key" }],
            AbortSignal.timeout(1000),
        ),
    ).toEqual({ saved: true });
    enabled = false;
    await expect(bridge.call("call", ["example/tools", "write", {}], AbortSignal.timeout(1000))).rejects.toThrow(
        "authority is unavailable",
    );
    expect(dispatches).toBe(1);
    expect(() =>
        providerWorkspaceBridge({
            gateway,
            instanceId: "foreign",
            owner: JSON.stringify(["instance", "site", "source"]),
        }),
    ).toThrow("scope");
});
test("persistent Agent execution inspects first and binds fresh execution authority without recreating saved work", async () => {
    const executions = new Map<string, WorkspaceExecutionBridge>(),
        calls: string[] = [];
    const record = { owner: "private-owner", conversation: { id: crypto.randomUUID() } } as AgentRecord;
    let authorized = 0;
    const workspace = persistentAgentWorkspace({
        record,
        executions,
        signal: AbortSignal.timeout(1000),
        claim: async () => {},
        uncertain: () => false,
        bridge: async () => null,
        authorize: async () => {
            authorized++;
        },
        invoke: async (_contract, capability) => {
            calls.push(capability);
            return { state: capability === "workspaces.get" ? "suspended" : "active", incarnation: 2 };
        },
        poll: async () => {
            await executions.get(executionId)!.authorize();
            return { output: "42", error: null };
        },
    });
    const executionId = crypto.randomUUID();
    await workspace.execute(executionId, "console.log(42)");
    expect(calls).not.toContain("workspaces.create");
    expect(executions.has(executionId)).toBe(false);
    expect(authorized).toBe(1);
    workspace.close();
    expect(executions.size).toBe(0);
});
test("unavailable Agent workspace admission never creates a replacement or dispatches task code", async () => {
    let calls = 0;
    const workspace = persistentAgentWorkspace({
        record: { owner: "private-owner", conversation: { id: crypto.randomUUID() } } as AgentRecord,
        executions: new Map(),
        signal: AbortSignal.timeout(1000),
        claim: async () => {},
        uncertain: () => false,
        authorize: async () => {},
        bridge: async () => null,
        invoke: async () => {
            calls++;
            throw new SystemCapabilityRefusal("ulvia/sandbox", "workspaces.get", "CORE_UNAVAILABLE");
        },
        poll: async () => {
            throw new Error("Must never poll");
        },
    });
    await expect(workspace.execute(crypto.randomUUID(), "mutate")).rejects.toThrow("no task code was submitted");
    expect(calls).toBe(1);
});
