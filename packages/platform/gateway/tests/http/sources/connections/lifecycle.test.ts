import { expect, test } from "bun:test";
import { SourceReturnConnections, SourceReturnConnectionConflict } from "@bernouy/cms-gateway/source/connections";
import { connectionFixture, owner, configuration } from "./fixture";

test("native return channels persist exact scoped identity, rotate by generation and revoke terminally without retaining tokens", async () => {
    const f = connectionFixture();
    expect(await f.create().get("same-opaque-id")).toBeNull();
    const input = configuration();
    const acknowledgement = await f.create().configure(input);
    expect(acknowledgement).toEqual({ installationId: input.installationId, generation: 1, configured: true });
    expect(JSON.stringify(acknowledgement)).not.toContain(input.token);
    expect(await f.create().configure(input)).toEqual(acknowledgement);
    expect((await f.create().get(input.installationId))?.owner).toEqual(owner);
    for (const changed of [
        { ...input, token: "z".repeat(64) },
        { ...input, gatewayOrigin: "https://other.example.test" },
    ]) {
        await expect(f.create().configure(changed)).rejects.toBeInstanceOf(SourceReturnConnectionConflict);
    }
    await f.create().configure({ ...configuration(2), token: "rotated-" + "y".repeat(64) });
    await expect(f.create().configure(input)).rejects.toBeInstanceOf(SourceReturnConnectionConflict);
    await expect(f.create().revoke(input.installationId, 1)).rejects.toBeInstanceOf(SourceReturnConnectionConflict);
    await f.create().revoke(input.installationId, 2);
    const after = [...f.records.values()];
    expect(after[0]).not.toContain("token");
    expect(after[0]).toContain('"status":"revoked"');
    expect(await f.create().get(input.installationId)).toBeNull();
    await f.create().revoke(input.installationId, 2);
    await expect(f.create().configure(configuration(4))).rejects.toBeInstanceOf(SourceReturnConnectionConflict);
    expect([...f.records.values()]).toEqual(after);
});

test("same opaque installation IDs stay isolated across CMS, site, Source, remote runtime and account", async () => {
    const f = connectionFixture();
    const owners = [
        owner,
        { ...owner, instanceId: "cms-b" },
        { ...owner, siteId: "site-b" },
        { ...owner, source: { ...owner.source, sourceId: "example/another" } },
        { ...owner, runtimeInstanceId: "runtime-b" },
        { ...owner, accountId: "account-b" },
    ];
    for (const [index, scope] of owners.entries()) {
        const connections = f.create(scope);
        expect(await connections.get("same-opaque-id")).toBeNull();
        await connections.configure({ ...configuration(), token: `private-${index}-${"x".repeat(48)}` });
    }
    expect(f.records.size).toBe(6);
    await f.create().revoke("same-opaque-id", 1);
    for (const scope of owners.slice(1)) {
        expect(await f.create(scope).get("same-opaque-id")).not.toBeNull();
    }
});

test("source release changes keep a stable key but require explicit higher-generation configuration", async () => {
    const f = connectionFixture();
    await f.create().configure(configuration());
    const next = f.create({
        ...owner,
        source: { ...owner.source, version: "2.0.0", digest: `sha256:${"b".repeat(64)}` },
    });
    await expect(next.get("same-opaque-id")).rejects.toThrow("explicit release review");
    await expect(next.configure(configuration())).rejects.toBeInstanceOf(SourceReturnConnectionConflict);
    await next.configure(configuration(2));
    expect(f.records.size).toBe(1);
    expect((await next.get("same-opaque-id"))?.generation).toBe(2);
    await expect(f.create().get("same-opaque-id")).rejects.toThrow("explicit release review");
});

test("competing initial configurations and rotations have one winner and stale requests never restore an older token", async () => {
    const f = connectionFixture();
    const attempts = await Promise.allSettled(
        Array.from({ length: 16 }, (_, index) =>
            f.create().configure({ ...configuration(), token: `token-${index}-${"x".repeat(48)}` }),
        ),
    );
    expect(attempts.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rotations = await Promise.allSettled(
        Array.from({ length: 16 }, (_, index) =>
            f.create().configure({ ...configuration(index + 2), token: `rotated-${index}-${"y".repeat(48)}` }),
        ),
    );
    const accepted = rotations.flatMap((result) => (result.status === "fulfilled" ? [result.value.generation] : []));
    expect(accepted.length).toBeGreaterThan(0);
    expect((await f.create().get("same-opaque-id"))?.generation).toBe(Math.max(...accepted));
    await f.create().configure(configuration(17));
    expect((await f.create().get("same-opaque-id"))?.generation).toBe(17);
    const before = [...f.records.values()];
    await expect(f.create().configure(configuration(2))).rejects.toBeInstanceOf(SourceReturnConnectionConflict);
    expect([...f.records.values()]).toEqual(before);
});

test("CAS contention refuses after four attempts without exposing or creating a credential", async () => {
    const f = connectionFixture();
    let attempts = 0;
    const storage = {
        ...f.storage,
        compareAndSet: async () => {
            attempts++;
            return false;
        },
    };
    const service = new SourceReturnConnections({ owner, storage });
    await expect(service.configure(configuration())).rejects.toBeInstanceOf(SourceReturnConnectionConflict);
    expect(attempts).toBe(4);
    expect(f.calls.read).toBe(4);
    expect(f.records.size).toBe(0);
});
