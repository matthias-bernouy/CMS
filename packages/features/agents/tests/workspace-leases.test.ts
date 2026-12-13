import { expect, test } from "bun:test";
import { Agents } from "@bernouy/agents";
import { fixture, context } from "./fixture";
import type { SandboxWorkspace } from "@bernouy/sandbox-service";
const view = (): SandboxWorkspace => ({
    id: crypto.randomUUID(),
    imageDigest: `sha256:${"a".repeat(64)}`,
    revision: 1,
    incarnation: 1,
    state: "active",
    createdAt: 1,
    lastActivityAt: 1,
    expiresAt: 1000000,
    failure: null,
    savedGeneration: 0,
    snapshotBytes: 0,
});
test("workspace mutation and a second coordinator's run admission serialize on the same persisted conversation", async () => {
    let entered!: () => void, finish!: () => void;
    const started = new Promise<void>((resolve) => {
            entered = resolve;
        }),
        gate = new Promise<void>((resolve) => {
            finish = resolve;
        });
    const workspace = view();
    const f = fixture(
        async () => {
            throw new Error("No model expected");
        },
        async (_record, action) => {
            if (action === "suspend") {
                entered();
                await gate;
                workspace.state = "suspended";
                workspace.revision++;
            }
            return { available: true, workspace: structuredClone(workspace) };
        },
    );
    const id = crypto.randomUUID();
    await f.agent.create(context, { id, title: "Atomic workspace operation" });
    const pending = f.agent.workspace(context, "suspend", { conversationId: id, expectedIncarnation: 1 });
    await started;
    const second = new Agents(f.options),
        head = await f.store.get("admin-a", id);
    expect(head!.lease?.kind).toBe("workspace");
    await expect(
        second.send(context, {
            conversationId: id,
            expectedRevision: head!.conversation.revision,
            message: "Must wait",
        }),
    ).rejects.toThrow("BUSY");
    expect((await f.store.get("admin-a", id))!.conversation.messages).toHaveLength(0);
    finish();
    const result = await pending;
    expect(result.workspace?.state).toBe("suspended");
    expect(result.operation).toBeNull();
    expect((await f.store.get("admin-a", id))!.lease).toBeNull();
});
test("expiry does not steal an uncertain workspace lease; independent inspection clears it only after a proven postcondition", async () => {
    const workspace = view();
    let attempts = 0;
    const f = fixture(
        async () => {
            throw new Error("No model expected");
        },
        async (_record, action) => {
            if (action === "delete") {
                attempts++;
                throw new Error("Lost worker acknowledgement");
            }
            return { available: true, workspace: structuredClone(workspace) };
        },
    );
    const id = crypto.randomUUID();
    await f.agent.create(context, { id, title: "Unknown lifecycle outcome" });
    await expect(
        f.agent.workspace(context, "delete", { conversationId: id, expectedIncarnation: 1, expectedRevision: 1 }),
    ).rejects.toThrow("Lost worker acknowledgement");
    const retained = await f.store.get("admin-a", id);
    retained!.lease!.expiresAt = Date.now() - 1;
    const revision = retained!.conversation.revision++;
    await f.store.replace(retained!, revision);
    const second = new Agents(f.options);
    await second.recover();
    const pending = await second.workspace(context, "get", { conversationId: id });
    expect(pending.operation?.action).toBe("delete");
    await expect(
        second.send(context, {
            conversationId: id,
            expectedRevision: pending.conversationRevision,
            message: "Unsafe overlap",
        }),
    ).rejects.toThrow("BUSY");
    workspace.state = "deleted";
    workspace.revision++;
    const inspected = await second.workspace(context, "get", { conversationId: id });
    expect(inspected.operation).toBeNull();
    expect((await f.store.get("admin-a", id))!.lease).toBeNull();
    expect(attempts).toBe(1);
});
