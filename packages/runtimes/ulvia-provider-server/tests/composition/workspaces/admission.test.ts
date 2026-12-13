import { TaskRequestNotStarted } from "@bernouy/agent-runtime";
import { expect, test } from "bun:test";
import { executionAccounting } from "../../../src/runtime/instances/composition/execution/accounting/executions";
import { persistentAgentWorkspace } from "../../../src/runtime/instances/composition/execution/agent/workspace";
import { SystemCapabilityRefusal } from "../../../src/runtime/instances/composition/execution/agent/state/calls";
import { QuotaError } from "@bernouy/resource-quotas";
import { SandboxWorkspaces, SandboxWorkspaceError } from "@bernouy/sandbox-service";
import { SystemJobError } from "@bernouy/system-jobs";
import type { Job, JobStore } from "@bernouy/system-jobs";
import type { AgentRecord } from "@bernouy/agents";
import type { SandboxWorkspaceBackend } from "@bernouy/sandbox-service";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
const context: ProviderCapabilityInvocationContext = {
    providerId: "provider",
    siteId: "site",
    requestId: "request",
    contractVersion: "1.1.0",
    idempotencyKey: "first-request",
};
const owner = JSON.stringify(["instance", "site", "installation"]);
test("exhausted execution history is a declared quota refusal before queue persistence or guest dispatch", async () => {
    const records = new Map<string, Job>();
    let executed = 0,
        allowed = false;
    const store: JobStore = {
        get: async (_owner, id) => records.get(id) ?? null,
        insert: async (job) => {
            records.set(job.id, job);
            return true;
        },
        next: async () => null,
        replace: async () => false,
        interrupted: async () => [],
    };
    const workspaceId = crypto.randomUUID();
    const api = new SandboxWorkspaces(
        { owner: async () => owner, current: async () => {} },
        {
            get: async () => ({ id: workspaceId, incarnation: 1, state: "active" }),
            execute: async () => {
                executed++;
                return { output: "ok", error: null };
            },
        } as unknown as SandboxWorkspaceBackend,
        {
            store,
            maximumSeconds: 30,
            now: Date.now,
            ...executionAccounting(
                {
                    hold: async (_owner, id) => {
                        if (!allowed) {
                            throw new QuotaError("QUOTA_EXCEEDED", "Instance resource allocation exceeded");
                        }
                        return { id, owner: { instanceId: "instance", installationId: "installation" } };
                    },
                },
                "workspace",
            ),
        },
    );
    const input = {
        workspaceId,
        executionId: crypto.randomUUID(),
        expectedIncarnation: 1,
        code: "console.log('not dispatched')",
    };
    await expect(api.start(context, input)).rejects.toMatchObject({ code: "QUOTA_EXCEEDED" });
    expect(records.size).toBe(0);
    expect(executed).toBe(0);
    allowed = true;
    expect((await api.start(context, { ...input, executionId: crypto.randomUUID() })).state).toBe("queued");
    expect(records.size).toBe(1);
    expect(executed).toBe(0);
});
test("workspace allocation refusal preserves typed errors and legacy contracts keep their declared error vocabulary", async () => {
    for (const [source, expected] of [
        ["ALLOCATION_DISABLED", "FORBIDDEN"],
        ["BUSY", "BUSY"],
        ["RESERVATION_CONFLICT", "CORE_UNAVAILABLE"],
    ] as const) {
        const budgets = {
            hold: async () => {
                throw new QuotaError(source, "Refused");
            },
        };
        await expect(
            executionAccounting(budgets, "workspace").admit!({ owner, id: "job" } as Job),
        ).rejects.toMatchObject({ code: expected });
    }
    const budgets = {
        hold: async () => {
            throw new QuotaError("QUOTA_EXCEEDED", "Full");
        },
    };
    await expect(executionAccounting(budgets, "ephemeral").admit!({ owner, id: "job" } as Job)).rejects.toBeInstanceOf(
        SystemJobError,
    );
    await expect(executionAccounting(budgets, "workspace").admit!({ owner, id: "job" } as Job)).rejects.toBeInstanceOf(
        SandboxWorkspaceError,
    );
});
test("a proven start quota refusal blocks the task without polling, replaying or claiming uncertain effects", async () => {
    let polls = 0,
        starts = 0;
    const workspace = persistentAgentWorkspace({
        record: { owner: "private-owner", conversation: { id: crypto.randomUUID() } } as AgentRecord,
        executions: new Map(),
        signal: AbortSignal.timeout(1000),
        claim: async () => {},
        uncertain: () => false,
        authorize: async () => {},
        bridge: async () => null,
        invoke: async (_contract, capability) => {
            if (capability === "workspaces.executions.start") {
                starts++;
                throw new SystemCapabilityRefusal("ulvia/sandbox", capability, "QUOTA_EXCEEDED");
            }
            return { state: "active", incarnation: 1 };
        },
        poll: async () => {
            polls++;
            return {};
        },
    });
    await expect(workspace.execute(crypto.randomUUID(), "mutate")).rejects.toBeInstanceOf(TaskRequestNotStarted);
    expect(starts).toBe(1);
    expect(polls).toBe(0);
    workspace.close();
});

test("only the current execution holds a bridge across ten thousand completed operations", async () => {
    const executions = new Map();
    const workspace = persistentAgentWorkspace({
        record: { owner: "private-owner", conversation: { id: crypto.randomUUID() } } as AgentRecord,
        executions,
        signal: new AbortController().signal,
        claim: async () => {},
        authorize: async () => {},
        uncertain: () => false,
        bridge: async () => null,
        invoke: async () => ({ state: "active", incarnation: 1 }),
        poll: async () => {
            expect(executions.size).toBe(1);
            return { output: "ok" };
        },
    });
    for (let i = 0; i < 10000; i++) {
        await workspace.execute(crypto.randomUUID(), "1");
        expect(executions.size).toBe(0);
    }
    workspace.close();
});
