import { expect, test } from "bun:test";
import { MemoryProviderOperationStore, ProviderOperationExecutor } from "@bernouy/ulvia-provider";
import { nativeContext, sourceId } from "./fixture";

test("native queued intent uses only the native worker even when an aggregate worker has identical capability coordinates", async () => {
    const store = new MemoryProviderOperationStore();
    const executor = new ProviderOperationExecutor(store);
    let aggregate = 0;
    let native = 0;
    executor.register(sourceId, "jobs.apply", async () => {
        aggregate++;
        return {};
    });
    executor.registerSource(
        sourceId,
        "jobs.apply",
        async () => {
            native++;
            return {};
        },
        () => [],
    );
    const queued = await executor.enqueue(sourceId, "jobs.apply", {}, nativeContext());
    await executor.stop();
    expect(await store.get("site-a", queued.operationId)).toMatchObject({ status: "succeeded" });
    expect(native).toBe(1);
    expect(aggregate).toBe(0);
});

test("a missing native worker cannot fall through to an aggregate handler", async () => {
    const store = new MemoryProviderOperationStore();
    const executor = new ProviderOperationExecutor(store);
    let effects = 0;
    executor.register(sourceId, "jobs.apply", async () => {
        effects++;
        return {};
    });
    const queued = await executor.enqueue(sourceId, "jobs.apply", {}, nativeContext());
    await executor.stop();
    expect(await store.get("site-a", queued.operationId)).toMatchObject({
        status: "failed",
        errorCode: "OPERATION_HANDLER_UNAVAILABLE",
    });
    expect(effects).toBe(0);
});
