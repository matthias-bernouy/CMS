import { expect, test } from "bun:test";
import { MemoryProviderOperationStore } from "@bernouy/ulvia-provider";
import type { ProviderOperationRecord } from "@bernouy/ulvia-provider";
import type { WorkflowCapability } from "@bernouy/workflows";
import { nativeOperationFixture } from "../../../../packages/runtimes/ulvia-provider-server/tests/stores/operations/sources/fixture";
import { readWorkflowSourceOperation } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/recovery/workflows/execution/operations";

test("Workflow operation polling requires exact native tenant/API/installation intent and does not infer a predecessor identity", async () => {
    const f = await nativeOperationFixture(new MemoryProviderOperationStore());
    const host = await f.mount();
    try {
        const { operationId } = await (await host.call()).json();
        const record = (await f.store.get(f.options.scope.siteId, operationId))!;
        const native = record.context.sourceInvocation!;
        const scope = { instanceId: native.instanceId, siteId: native.siteId };
        const resolved: WorkflowCapability = {
            operationReadable: true,
            capability: host.registrations[0]!.versions[0]!.capability,
            target: {
                installationId: native.installationId,
                contractId: native.requested.sourceId,
                version: native.requested.version,
                digest: native.requested.digest,
                capabilityId: native.capabilityId,
                endpoint: "https://notes.example.com",
                accountId: native.accountId,
                instanceId: native.runtimeInstanceId,
            },
        };
        let reads = 0;
        let row: ProviderOperationRecord | null = record;
        const store = {
            get: async () => {
                reads++;
                return row;
            },
        };
        expect(await readWorkflowSourceOperation(store, scope, resolved, operationId)).toEqual({ state: "waiting" });
        row = { ...record, status: "succeeded", result: true };
        expect(await readWorkflowSourceOperation(store, scope, resolved, operationId)).toEqual({
            state: "succeeded",
            output: true,
        });
        const expected = { ...resolved, target: { ...resolved.target } };
        let release!: () => void;
        const held = readWorkflowSourceOperation(
            {
                get: async () => {
                    await new Promise<void>((resolve) => {
                        release = resolve;
                    });
                    return row;
                },
            },
            scope,
            expected,
            operationId,
        );
        expected.target = { ...expected.target, accountId: "changed-after-IO" };
        release();
        expect(await held).toEqual({ state: "succeeded", output: true });
        for (const patch of [
            { sourceInvocation: undefined },
            { sourceInvocation: { ...native, instanceId: "foreign-cms" } },
            { sourceInvocation: { ...native, siteId: "foreign-site" } },
            { sourceInvocation: { ...native, installationId: "another-installation" } },
            { sourceInvocation: { ...native, accountId: "another-account" } },
            { sourceInvocation: { ...native, runtimeInstanceId: "another-runtime" } },
            {
                sourceInvocation: {
                    ...native,
                    requested: { ...native.requested, digest: `sha256:${"f".repeat(64)}` as const },
                },
            },
        ]) {
            row = { ...record, context: { ...record.context, ...patch } };
            await expect(readWorkflowSourceOperation(store, scope, resolved, operationId)).rejects.toHaveProperty(
                "code",
                "PLAN_UNAVAILABLE",
            );
        }
        for (const foreign of [
            { ...record, siteId: "foreign-site" },
            { ...record, context: { ...record.context, siteId: "foreign-site" } },
            { ...record, context: { ...record.context, contractVersion: "9.0.0" } },
        ]) {
            row = foreign;
            await expect(readWorkflowSourceOperation(store, scope, resolved, operationId)).rejects.toHaveProperty(
                "code",
                "PLAN_UNAVAILABLE",
            );
        }
        row = { ...record, status: "failed", errorCode: "DECLARED", errorOutput: { reason: "refused" } };
        expect(await readWorkflowSourceOperation(store, scope, resolved, operationId)).toEqual({
            state: "failed",
            errorCode: "DECLARED",
            errorOutput: { reason: "refused" },
        });
        expect(f.control.effects).toBe(0);
        const before = reads;
        await expect(
            readWorkflowSourceOperation(store, scope, { ...resolved, operationReadable: false }, operationId),
        ).rejects.toHaveProperty("code", "PLAN_UNAVAILABLE");
        expect(reads).toBe(before);
    } finally {
        await host.executor.stop();
    }
});
