import { expect, test } from "bun:test";
import { receiptFixture } from "./fixture";
import { nativeInvocation, origin } from "./native.fixture";

test("native browser retries preserve the exact predecessor receipt without resending", async () => {
    const f = receiptFixture();
    const native = nativeInvocation();
    const { sourceInvocation: _, ...context } = native.context;
    let effects = 0;
    const send = async () => ({ sent: ++effects });
    await f.executor().execute({ ...native, context }, send);
    const before = JSON.stringify([...f.documents.values()]);
    expect(await f.executor().execute(native, send)).toEqual({ sent: 1 });
    const alias = nativeInvocation();
    expect(
        await f.executor().execute(
            {
                ...alias,
                context: {
                    ...alias.context,
                    sourceInvocation: {
                        ...alias.context.sourceInvocation!,
                        requested: {
                            sourceId: "ulvia/cms.emailer",
                            version: "2.0.0",
                            digest: `sha256:${"e".repeat(64)}`,
                        },
                    },
                    contractVersion: "2.0.0",
                    invocation: { ...alias.context.invocation!, contractId: "ulvia/cms.emailer" },
                },
            },
            send,
        ),
    ).toEqual({ sent: 1 });
    expect(effects).toBe(1);
    expect(f.documents.size).toBe(1);
    expect(JSON.stringify([...f.documents.values()])).toBe(before);
});

for (const delegated of [false, true]) {
    test(`native ${delegated ? "delegated" : "machine"} caller identity includes Source and survives pin/key rotation`, async () => {
        const f = receiptFixture();
        const call = (sourceId: string, rotated = false) => {
            const provenance = origin(sourceId);
            if (rotated) {
                Object.assign(provenance, {
                    source: { ...provenance.source, version: "2.0.0", digest: `sha256:${"e".repeat(64)}` },
                    credentialFingerprint: `sha256:${"f".repeat(64)}`,
                });
            }
            return delegated
                ? nativeInvocation({ kind: "administrator", subjectId: "admin-a" }, provenance)
                : nativeInvocation({ kind: "source", ...provenance });
        };
        let effects = 0;
        const send = async () => ({ sent: ++effects });
        await f.executor().execute(call("example/caller"), send);
        expect(await f.executor().execute(call("example/caller", true), send)).toEqual({ sent: 1 });
        const before = JSON.stringify([...f.documents.values()]);
        await expect(f.executor().execute(call("example/other"), send)).rejects.toMatchObject({
            code: "INVALID_INPUT",
        });
        expect(effects).toBe(1);
        expect(f.documents.size).toBe(1);
        expect(JSON.stringify([...f.documents.values()])).toBe(before);
    });
}

test("ambiguous predecessor machine receipts refuse native replay without creating a fresh receipt", async () => {
    const f = receiptFixture();
    const native = nativeInvocation({ kind: "source", ...origin() });
    const { sourceInvocation: _, ...context } = native.context;
    let effects = 0;
    const send = async () => ({ sent: ++effects });
    await f.executor().execute({ ...native, context }, send);
    const before = JSON.stringify([...f.documents.values()]);
    await expect(f.executor().execute(native, send)).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect(effects).toBe(1);
    expect(f.documents.size).toBe(1);
    expect(JSON.stringify([...f.documents.values()])).toBe(before);
});

test("native principal scope and mirror mismatches refuse before receipt storage", async () => {
    const f = receiptFixture();
    const native = nativeInvocation({ kind: "source", ...origin() });
    for (const patch of [
        { instanceId: "another-cms" },
        { siteId: "another-site" },
        { requestId: crypto.randomUUID() },
        { capabilityId: "another-command" },
        { connectionId: "injected" },
    ]) {
        await expect(
            f.executor().execute(
                {
                    ...native,
                    context: {
                        ...native.context,
                        sourceInvocation: { ...native.context.sourceInvocation!, ...patch },
                    },
                },
                async () => {
                    throw new Error("must not execute");
                },
            ),
        ).rejects.toThrow("provenance");
    }
    expect(f.calls.insert).toBe(0);
    expect(f.calls.find).toBe(0);
    expect(f.documents.size).toBe(0);
});
