import { expect, test } from "bun:test";
import { SourceReturnConnections } from "@bernouy/cms-gateway/source/connections";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { configuration, connectionFixture, owner } from "./fixture";

test("invalid native connection inputs refuse before persistence; canonical HTTPS and explicit local/private HTTP are separate", async () => {
    const f = connectionFixture();
    for (const patch of [
        { generation: 0 },
        { generation: 1.5 },
        { generation: Number.MAX_SAFE_INTEGER },
        { installationId: "bad/id" },
        { token: "short" },
        { token: "x".repeat(513) },
        { token: " " + "x".repeat(64) },
        ...[
            "http://public.example.test",
            "https://UPPER.example.test",
            "https://user:pass@cms.test",
            "https://cms.test/path",
            "https://cms.test/?query",
            "https://cms.test/#hash",
            "file:///tmp/x",
        ].map((gatewayOrigin) => ({ gatewayOrigin })),
    ]) {
        await expect(f.create().configure({ ...configuration(), ...patch })).rejects.toThrow();
    }
    await expect(f.create().get("invalid/id")).rejects.toThrow();
    await expect(f.create().revoke("same-opaque-id", 0)).rejects.toThrow();
    expect(f.calls).toEqual({ read: 0, write: 0 });
    await f.create().configure({ ...configuration(), gatewayOrigin: "http://127.0.0.1:5103" });
    await new SourceReturnConnections({ owner, storage: f.storage, allowPrivateHttp: true }).configure({
        ...configuration(2),
        gatewayOrigin: "http://gateway.namespace.cluster:5101",
    });
    expect(f.records.size).toBe(1);
});

test("malformed current records refuse without defaults, predecessor aliases, repair or secret-bearing mutation", async () => {
    const f = connectionFixture();
    await f.create().configure(configuration());
    const [key, good] = [...f.records][0]!;
    const value = JSON.parse(good);
    const corruptions = Object.keys(value).map((field) => {
        const changed = { ...value };
        delete changed[field];
        return canonicalizeIJson(changed);
    });
    const { token: _token, ...withoutToken } = value;
    corruptions.push(
        canonicalizeIJson({ ...value, extra: true }),
        canonicalizeIJson({ ...value, status: "revoked" }),
        canonicalizeIJson({ ...value, generation: 0 }),
        canonicalizeIJson({ ...withoutToken, status: ["revoked"] }),
        canonicalizeIJson({ ...value, owner: { ...owner, siteId: "site-b" } }),
        canonicalizeIJson({ ...value, installationId: "another-installation" }),
        " " + good,
        JSON.stringify({
            connectionId: "same-opaque-id",
            cmsUrl: "https://cms.test",
            token: configuration().token,
            generation: 1,
        }),
        JSON.stringify({ value: "x".repeat(8192) }),
    );
    const writes = f.calls.write;
    for (const bad of corruptions) {
        f.records.set(key, bad);
        await expect(f.create().get("same-opaque-id")).rejects.toThrow();
        await expect(f.create().configure(configuration(2))).rejects.toThrow();
        await expect(f.create().revoke("same-opaque-id", 1)).rejects.toThrow();
        expect(f.records.get(key)).toBe(bad);
    }
    expect(f.calls.write).toBe(writes);
});

test("owner, input and store methods are captured before asynchronous CAS work", async () => {
    const f = connectionFixture();
    const scope = structuredClone(owner);
    const storage = { ...f.storage };
    const service = new SourceReturnConnections({ owner: scope, storage });
    const gate = Promise.withResolvers<string | null>();
    const waiting = new SourceReturnConnections({
        owner,
        storage: { get: () => gate.promise, compareAndSet: f.storage.compareAndSet },
    });
    const input = { ...configuration() };
    const configuring = waiting.configure(input);
    input.token = "changed-" + "y".repeat(64);
    Object.assign(scope, { siteId: "another-site" });
    storage.get = async () => {
        throw new Error("Changed store must not run");
    };
    storage.compareAndSet = async () => {
        throw new Error("Changed CAS must not run");
    };
    gate.resolve(null);
    await configuring;
    expect((await service.get("same-opaque-id"))?.token).toBe(configuration().token);
    expect((await service.get("same-opaque-id"))?.owner.siteId).toBe(owner.siteId);
});
