import { expect, test } from "bun:test";
import { MemoryProviderOperationStore } from "@bernouy/ulvia-provider";
import { nativeOperationFixture } from "./fixture";

test("native durable intent survives receiver/worker recreation and transport expiry without retaining a delegation bearer", async () => {
    const f = await nativeOperationFixture(new MemoryProviderOperationStore());
    const first = await f.mount();
    const expiresAt = f.claims("notes.write").expiresAt * 1000;
    const response = await first.call({ delegation: { ticket: "a".repeat(43), expiresAt } });
    expect(response.status).toBe(202);
    const { operationId } = await response.json();
    const queued = (await f.store.get(f.options.scope.siteId, operationId))!;
    expect(queued.status).toBe("queued");
    expect(queued.context.sourceInvocation).toBeDefined();
    expect(queued.context.sourceInvocation).not.toHaveProperty("delegation");
    expect(queued.context).not.toHaveProperty("delegation");
    expect(JSON.stringify(queued)).not.toContain("a".repeat(43));
    expect(queued.context.invocation?.bindingId).toBe("http");
    expect(queued.context).not.toHaveProperty("http");
    await first.executor.stop();
    f.setClock(Math.floor(expiresAt / 1000) + 300);
    f.control.held = false;
    const second = await f.mount();
    try {
        const before = { ...f.reads };
        expect(await second.executor.recover()).toBe(1);
        expect(f.control.effects).toBe(1);
        expect(f.phases.map(({ phase }) => phase)).toEqual(["prepare", "execute"]);
        expect(Object.isFrozen(f.phases[0]!.input)).toBe(true);
        expect(f.phases[0]!.input).toBe(f.phases[1]!.input);
        expect(f.reads.full - before.full).toBe(2);
        expect(f.reads.metadata - before.metadata).toBe(2);
        expect((await f.store.get(f.options.scope.siteId, operationId))?.result).toBe(true);
        expect(await (await second.call()).json()).toEqual({ operationId });
        expect(f.control.effects).toBe(1);
        expect(await second.executor.recover()).toBe(0);
    } finally {
        await second.executor.stop();
    }
});

test("native worker authorization and adapter identities are captured at mounting", async () => {
    const f = await nativeOperationFixture(new MemoryProviderOperationStore());
    const host = await f.mount();
    host.options.authorizeRecoveredOperation = async () => {
        throw new Error("Changed callback must not run");
    };
    const { operationId } = await (await host.call()).json();
    f.control.held = false;
    try {
        await host.executor.recover();
        expect((await f.store.get(f.options.scope.siteId, operationId))?.status).toBe("succeeded");
        expect(f.control.effects).toBe(1);
    } finally {
        await host.executor.stop();
    }
});
