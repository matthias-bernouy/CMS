import { expect, test } from "bun:test";
import { MemoryProviderOperationStore } from "@bernouy/ulvia-provider";
import { nativeOperationFixture } from "./fixture";

test("revoked actor, disabled approval and authority changes during a worker guard or host await never mutate business state", async () => {
    for (const change of ["actor", "disabled", "guard", "host"] as const) {
        const f = await nativeOperationFixture(new MemoryProviderOperationStore());
        const host = await f.mount();
        const response = await host.call();
        expect(response.status).toBe(202);
        const { operationId } = await response.json();
        const before = (await f.store.get(f.options.scope.siteId, operationId))!;
        const disable = async () => f.set({ ...f.current().installation, status: "disabled" });
        if (change === "actor") {
            f.control.allowed = false;
        } else if (change === "disabled") {
            await disable();
        } else if (change === "guard") {
            f.control.guard = disable;
        } else {
            f.control.authorize = async ({ phase }) => {
                if (phase === "execute") {
                    await disable();
                }
                return true;
            };
        }
        f.control.held = false;
        try {
            expect(await host.executor.recover()).toBe(1);
            const after = (await f.store.get(f.options.scope.siteId, operationId))!;
            expect(after.status).toBe("failed");
            expect(after.input).toEqual(before.input);
            expect(after.context).toEqual(before.context);
            expect(f.control.effects).toBe(0);
        } finally {
            await host.executor.stop();
        }
    }
});

test("foreign, corrupted and transient-bearing native intents refuse before installation IO or host grants", async () => {
    const f = await nativeOperationFixture(new MemoryProviderOperationStore());
    const host = await f.mount();
    const { operationId } = await (await host.call()).json();
    const record = (await f.store.get(f.options.scope.siteId, operationId))!;
    const context = record.context;
    const claims = context.sourceInvocation!;
    const before = { ...f.reads };
    for (const changed of [
        { ...context, providerId: "other/authority" },
        { ...context, invocation: { ...context.invocation!, instanceId: "another-cms" } },
        { ...context, sourceInvocation: { ...claims, siteId: "another-site" } },
        { ...context, sourceInvocation: { ...claims, runtimeInstanceId: "another-runtime" } },
        {
            ...context,
            sourceInvocation: { ...claims, requested: { ...claims.requested, digest: `sha256:${"f".repeat(64)}` } },
        },
        { ...context, invocation: { ...context.invocation!, bindingId: "missing" } },
        {
            ...context,
            sourceInvocation: { ...claims, delegation: { ticket: "a".repeat(43), expiresAt: claims.expiresAt * 1000 } },
        },
        { ...context, delegation: { ticket: "a".repeat(43), expiresAt: claims.expiresAt * 1000 } },
        { ...context, sourceInvocation: undefined },
    ]) {
        await expect(host.registrations[0]!.execute(record.input, changed)).rejects.toThrow();
    }
    expect(f.reads).toEqual(before);
    expect(f.phases).toEqual([]);
    expect(f.control.effects).toBe(0);
    expect(await f.store.get(f.options.scope.siteId, operationId)).toEqual(record);
    await host.executor.stop();
});
