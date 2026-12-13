import { expect, test } from "bun:test";
import { witnessFixture } from "./witness.fixture";

test.each(["ulvia/cms.installations", "ulvia/agents", "ulvia/llm", "ulvia/sandbox"])(
    "same-Core acceptance for %s binds actual dispatch, exact actor/target and input, then disappears on completion",
    async (sourceId) => {
        const f = await witnessFixture(sourceId);
        expect(() => f.accepted.assert(f.claims, {})).toThrow("not accepted");
        const transport = f.accepted.wrap({
            sendForGateway: async (dispatch) => {
                expect(() => f.accepted.assert(f.claims, {})).toThrow("not accepted");
                await dispatch.authorizeDispatch();
                dispatch.onDispatch();
                for (const claims of [
                    { ...f.claims, instanceId: "foreign" },
                    { ...f.claims, siteId: "foreign" },
                    { ...f.claims, authorityDigest: `sha256:${"f".repeat(64)}` as const },
                    { ...f.claims, actor: { kind: "administrator" as const, subjectId: "another" } },
                    { ...f.claims, eventCausation: ["a".repeat(64)] },
                    { ...f.claims, connectionId: "injected-connection" },
                    { ...f.claims, trace: { traceId: "altered-trace", spanId: "altered-span" } },
                    { ...f.claims, rootRequestId: crypto.randomUUID() },
                    { ...f.claims, delegation: { ticket: "a".repeat(43), expiresAt: f.claims.expiresAt * 1000 } },
                ]) {
                    expect(() => f.accepted.assert(claims, {})).toThrow("not accepted");
                }
                f.accepted.assert(f.claims, {});
                expect(() => f.accepted.assert(f.claims, { changed: true })).toThrow("not accepted");
                expect(() => f.accepted.assert(structuredClone(f.claims), {})).toThrow("not accepted");
                return { output: true };
            },
        });
        expect(await transport.sendForGateway(f.dispatch)).toEqual({ output: true });
        expect(() => f.accepted.assert(f.claims, {})).toThrow("not accepted");
        expect(f.dispatch.onDispatch).toHaveBeenCalledTimes(1);
    },
);
test("failed and expired accepted invocations cannot authorize replay or retain capacity", async () => {
    const f = await witnessFixture();
    const transport = f.accepted.wrap({
        sendForGateway: async (dispatch) => {
            dispatch.onDispatch();
            f.accepted.assert(f.claims, {});
            f.advance();
            expect(() => f.accepted.assert(f.claims, {})).toThrow("not accepted");
            throw new Error("lost native response");
        },
    });
    await expect(transport.sendForGateway(f.dispatch)).rejects.toThrow("lost native response");
    expect(() => f.accepted.assert(f.claims, {})).toThrow("not accepted");
});
test("accepted administrator requests have a bounded shared pending budget and release every entry", async () => {
    const f = await witnessFixture();
    const release: (() => void)[] = [];
    const transport = f.accepted.wrap({
        sendForGateway: async (dispatch) => {
            dispatch.onDispatch();
            await new Promise<void>((resolve) => release.push(resolve));
            return { output: true };
        },
    });
    const requests = Array.from({ length: 64 }, () =>
        transport.sendForGateway({ ...f.dispatch, requestId: crypto.randomUUID() }),
    );
    await expect(transport.sendForGateway({ ...f.dispatch, requestId: crypto.randomUUID() })).rejects.toThrow("budget");
    for (const close of release) {
        close();
    }
    await Promise.all(requests);
    const next = transport.sendForGateway(f.dispatch);
    release.at(-1)!();
    expect(await next).toEqual({ output: true });
});

test("completion of an expired invocation cannot remove a newer witness under the same request ID", async () => {
    const f = await witnessFixture();
    const release: (() => void)[] = [];
    const transport = f.accepted.wrap({
        sendForGateway: async (dispatch) => {
            dispatch.onDispatch();
            await new Promise<void>((resolve) => release.push(resolve));
            return { output: true };
        },
    });
    const old = transport.sendForGateway(f.dispatch);
    f.advance();
    const current = transport.sendForGateway({ ...f.dispatch });
    release[0]!();
    await old;
    const claims = { ...f.claims, issuedAt: f.claims.issuedAt + 31, expiresAt: f.claims.expiresAt + 31 };
    f.accepted.assert(claims, {});
    release[1]!();
    await current;
    expect(() => f.accepted.assert(claims, {})).toThrow("not accepted");
});
