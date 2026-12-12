import { expect, test } from "bun:test";
import { nativeContext, operationFixture, origin, sourceId } from "./fixture";

for (const delegated of [false, true]) {
    test(`native ${delegated ? "delegated" : "machine"} operations refuse another Source sharing an opaque installation ID`, async () => {
        const f = operationFixture();
        const context = (id: string, rotated = false) => {
            const provenance = origin(id);
            if (rotated) {
                Object.assign(provenance, {
                    source: { ...provenance.source, version: "2.0.0", digest: `sha256:${"e".repeat(64)}` },
                    credentialFingerprint: `sha256:${"f".repeat(64)}`,
                });
            }
            return delegated
                ? nativeContext({ kind: "administrator", subjectId: "user-alias" }, provenance)
                : nativeContext({ kind: "source", ...provenance });
        };
        const first = await f.enqueue(context("example/caller"));
        expect(await f.enqueue(context("example/caller", true))).toEqual(first);
        const before = await f.store.get("site-a", first.operationId);
        await expect(f.enqueue(context("example/other"))).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
        expect(await f.store.get("site-a", first.operationId)).toEqual(before);
        expect((await f.store.list("site-a", sourceId, undefined, 10)).items).toHaveLength(1);
        expect(await f.store.get("site-b", first.operationId)).toBeNull();
        await f.executor.stop();
    });
}

test("predecessor browser operation identity survives native adoption; ambiguous machine identity refuses", async () => {
    for (const machine of [false, true]) {
        const f = operationFixture();
        const native = nativeContext(
            machine ? { kind: "source", ...origin() } : { kind: "administrator", subjectId: "user-alias" },
        );
        const { sourceInvocation: _, ...context } = native;
        const first = await f.enqueue(context);
        const before = await f.store.get("site-a", first.operationId);
        if (machine) {
            await expect(f.enqueue(native)).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
        } else {
            expect(await f.enqueue(native)).toEqual(first);
            await expect(f.enqueue({ ...context, subjectId: "other-user" })).rejects.toMatchObject({
                code: "IDEMPOTENCY_CONFLICT",
            });
        }
        expect(await f.store.get("site-a", first.operationId)).toEqual(before);
        expect((await f.store.list("site-a", sourceId, undefined, 10)).items).toHaveLength(1);
        await f.executor.stop();
    }
});

test("native operation rejects foreign scope and mismatched provenance before any receipt lookup", async () => {
    const f = operationFixture();
    const context = nativeContext();
    for (const patch of [
        { instanceId: "cms-b" },
        { siteId: "site-b" },
        { capabilityId: "jobs.other" },
        { requestId: crypto.randomUUID() },
    ]) {
        await expect(
            f.enqueue({ ...context, sourceInvocation: { ...context.sourceInvocation!, ...patch } }),
        ).rejects.toThrow("provenance");
    }
    await expect(f.executor.enqueue("example/another-api", "jobs.apply", {}, context)).rejects.toThrow("Source API");
    expect(f.store.lookups).toBe(0);
    expect((await f.store.list("site-a", sourceId, undefined, 10)).items).toHaveLength(0);
    await f.executor.stop();
});
