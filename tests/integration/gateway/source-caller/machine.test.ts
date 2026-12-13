import { expect, test } from "bun:test";
import { sourceCallerFixture } from "./fixture";
import { createSourceMachineCaller } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/gateway/native/sources/caller/machine";
import { runWithTraceContext } from "@bernouy/logging/tracing";

async function fixture() {
    const f = await sourceCallerFixture();
    const route = (await f.resolver.resolve(f.scope, "example/notes"))!;
    const installed = route.installation.installation;
    const options = {
        scope: f.scope,
        source: installed.approval.source,
        receiver: {
            authorityId: installed.authorityId,
            accountId: installed.accountId,
            runtimeInstanceId: installed.runtimeInstanceId,
            endpoint: installed.endpoint,
        },
        routes: f.resolver,
        credentials: { state: f.state },
        invoker: { invoke: f.invoke, assertAuthorized: f.authorize },
    };
    return { ...f, options, caller: createSourceMachineCaller(options) };
}
test("background Source intent requires no fabricated invocation claims and never acquires browser delegation", async () => {
    const f = await fixture();
    expect(await f.caller.invoke("example/target", "read", {}, { authority: "source" })).toMatchObject({
        kind: "success",
    });
    expect(f.invoke.mock.calls[0]![0]).toMatchObject({
        ...f.scope,
        actor: { kind: "source", source: f.claims.source, credentialFingerprint: f.credential().fingerprint },
    });
    expect(f.invoke.mock.calls[0]![0]).not.toHaveProperty("delegationTicket");
    await expect(f.caller.invoke("example/target", "read", {}, { authority: "delegated" })).rejects.toThrow(
        "explicit machine intent",
    );
    expect(f.invoke).toHaveBeenCalledTimes(1);
});

test.each(["source", "authorityId", "runtimeInstanceId", "accountId", "endpoint"])(
    "background Source origin refuses changed %s without effects",
    async (field) => {
        const f = await fixture();
        const options =
            field === "source"
                ? { ...f.options, source: { ...f.options.source, digest: `sha256:${"f".repeat(64)}` } }
                : { ...f.options, receiver: { ...f.options.receiver, [field]: "foreign" } };
        await expect(
            createSourceMachineCaller(options).invoke("example/target", "read", {}, { authority: "source" }),
        ).rejects.toThrow("mounted code/account");
        expect(f.invoke).not.toHaveBeenCalled();
        expect(f.state).not.toHaveBeenCalled();
    },
);

test("background Source calls snapshot body and options and recheck return credential state", async () => {
    const f = await fixture();
    const input = { body: "before" };
    const options = { authority: "source" as const, idempotencyKey: "original" };
    const pending = f.caller.invoke("example/target", "write", input, options);
    input.body = "changed";
    options.idempotencyKey = "changed";
    await pending;
    expect(f.invoke.mock.calls[0]![0]).toMatchObject({ input: { body: "before" }, idempotencyKey: "original" });
    f.setCredential({ ...f.credential(), status: "revoked" });
    await expect(f.caller.invoke("example/target", "write", {}, { authority: "source" })).rejects.toThrow(
        "return authority",
    );
    expect(f.invoke).toHaveBeenCalledTimes(1);
});

test("code-bound machine calls retain the active parent trace without acquiring its browser actor", async () => {
    const f = await fixture();
    const trace = { traceId: crypto.randomUUID(), spanId: crypto.randomUUID() };
    const expected = { ...trace };
    const pending = runWithTraceContext(trace, () =>
        f.caller.invoke("example/target", "read", {}, { authority: "source" }),
    );
    trace.traceId = crypto.randomUUID();
    await pending;
    expect(f.invoke.mock.calls[0]![0]).toMatchObject({ trace: expected, actor: { kind: "source" } });
    expect(f.invoke.mock.calls[0]![0].actor).not.toHaveProperty("subjectId");
});

test("background facts snapshot bounded Event ancestry before authority IO without changing principal identity", async () => {
    const f = await fixture();
    const ancestry = ["a".repeat(64)];
    const pending = f.caller.invoke("example/target", "publish", {}, { authority: "source" }, ancestry);
    ancestry[0] = "b".repeat(64);
    await pending;
    expect(f.invoke.mock.calls[0]![0]).toMatchObject({ eventCausation: ["a".repeat(64)], actor: { kind: "source" } });
    f.state.mockClear();
    await expect(
        f.caller.invoke("example/target", "publish", {}, { authority: "source" }, ["invalid"]),
    ).rejects.toThrow("ancestry");
    await expect(
        f.caller.invoke("example/target", "publish", {}, { authority: "source" }, Array(33).fill("a".repeat(64))),
    ).rejects.toThrow("ancestry");
    expect(f.state).not.toHaveBeenCalled();
    expect(f.invoke).toHaveBeenCalledTimes(1);
});
