import { expect, test } from "bun:test";
import { routingFixture, grants } from "./fixture";
import { sourceFixture } from "../../../../sources/tests/fixture";

test("native routes resolve exact parents without manifests and cache only immutable graph metadata", async () => {
    const f = await routingFixture();
    const base = await f.add("example/base", {}, false);
    const parent = { sourceId: base.release.sourceId, version: base.release.version, digest: base.digest };
    const template = await sourceFixture("example/leaf");
    const leaf = await f.add("example/leaf", {
        extends: parent,
        capabilities: template.capabilities.map((cap) => ({
            ...cap,
            id: "notes.leaf",
            bindings: cap.bindings.map((binding) => ({ ...binding, path: "/leaf" })),
        })),
    });
    await f.review();
    f.reset();
    const route = await f.resolver.resolve(f.scope, "example/base");
    expect(route?.source.digest).toBe(leaf.digest);
    expect(route?.requested).toEqual(parent);
    expect(route?.capabilities.map(({ owner, definition }) => [owner.sourceId, definition.id])).toEqual([
        ["example/base", "notes.available"],
    ]);
    expect(Object.hasOwn(route!, "manifest")).toBe(false);
    expect(f.calls).toEqual({ metadata: 2, selections: 1, source: 2, installation: 1, authority: 1 });
    f.reset();
    const concrete = await f.resolver.resolve(f.scope, "example/leaf");
    expect(concrete?.capabilities).toHaveLength(2);
    expect(f.calls).toEqual({ metadata: 2, selections: 0, source: 0, installation: 1, authority: 1 });
    expect(await f.resolver.resolve(f.scope, "example/absent")).toBeNull();
});

test("foreign scopes and forged routes cannot read mutable state or metadata", async () => {
    const f = await routingFixture();
    await f.add("example/notes");
    await f.review();
    f.reset();
    await expect(f.resolver.resolve({ ...f.scope, instanceId: "foreign" }, "example/notes")).rejects.toThrow(
        "another instance",
    );
    await expect(f.resolver.resolve({ ...f.scope, siteId: "foreign" }, "example/notes")).rejects.toThrow(
        "another instance",
    );
    await expect(f.resolver.resolve(f.scope, "bad source")).rejects.toThrow();
    expect(await f.resolver.isCurrent({ ...f.scope } as never)).toBe(false);
    expect(f.calls).toEqual({ metadata: 0, selections: 0, source: 0, installation: 0, authority: 0 });
});

test("changed grants invalidate old routes while observation changes force a fresh readiness read", async () => {
    const f = await routingFixture();
    await f.add("example/notes");
    await f.review();
    const first = (await f.resolver.resolve(f.scope, "example/notes"))!;
    expect(await f.resolver.isCurrent(first)).toBe(true);
    f.replaceRow("example/notes", (row) => ({
        ...row,
        revision: row.revision + 1,
        observation: { ...row.observation!, report: { ...row.observation!.report, status: "unavailable" } },
    }));
    expect(await f.resolver.isCurrent(first)).toBe(false);
    await expect(f.resolver.resolve(f.scope, "example/notes")).rejects.toHaveProperty("code", "not_ready");
    f.replaceRow("example/notes", (row) => ({
        ...row,
        revision: row.revision + 1,
        observation: { ...row.observation!, report: { ...row.observation!.report, status: "ready" } },
    }));
    const restored = (await f.resolver.resolve(f.scope, "example/notes"))!;
    await f.review({ ...grants, denied: [{ sourceId: "example/notes", capabilityId: "notes.available" }] });
    expect(await f.resolver.isCurrent(restored)).toBe(false);
    expect((await f.resolver.resolve(f.scope, "example/notes"))?.grants.denied).toHaveLength(1);
});

test("revocation, unrevised approvals, expired/future observations and mid-read races refuse", async () => {
    const f = await routingFixture();
    await f.add("example/notes");
    await f.review();
    const before = f.rows.get(`example/notes\0retained-installation`)!;
    f.replaceRow("example/notes", (row) => ({ ...row, installation: { ...row.installation, status: "revoked" } }));
    await expect(f.resolver.resolve(f.scope, "example/notes")).rejects.toHaveProperty(
        "code",
        "installation_unavailable",
    );
    f.rows.set(`example/notes\0retained-installation`, before);
    f.replaceRow("example/notes", (row) => ({
        ...row,
        installation: { ...row.installation, credentialRef: "${ROTATED_FORWARD}" },
    }));
    await expect(f.resolver.resolve(f.scope, "example/notes")).rejects.toHaveProperty("code", "stale_route");
    await f.review();
    f.setClock("2026-12-12T00:01:00.001Z");
    await expect(f.resolver.resolve(f.scope, "example/notes")).rejects.toHaveProperty("code", "not_ready");
    f.setClock("2026-12-11T23:59:59Z");
    await expect(f.resolver.resolve(f.scope, "example/notes")).rejects.toHaveProperty("code", "not_ready");
    f.setClock("2026-12-12T00:00:01Z");
    f.hooks.afterInstallationRead = async () => {
        f.replaceRow("example/notes", (row) => ({ ...row, revision: row.revision + 1 }));
    };
    await expect(f.resolver.resolve(f.scope, "example/notes")).rejects.toHaveProperty("code", "stale_route");
});

test("an identical ready heartbeat has a single bounded recheck, while changes and a second race refuse", async () => {
    const f = await routingFixture();
    await f.add("example/notes");
    await f.review();
    const first = (await f.resolver.resolve(f.scope, "example/notes"))!;
    f.setClock("2026-12-12T00:00:25Z");
    f.replaceRow("example/notes", (row) => ({
        ...row,
        revision: row.revision + 1,
        observation: { ...row.observation!, observedAt: "2026-12-12T00:00:25Z" },
    }));
    f.reset();
    expect(await f.resolver.isCurrent(first)).toBe(true);
    expect(f.calls).toEqual({ metadata: 2, selections: 0, source: 0, installation: 1, authority: 2 });
    const second = (await f.resolver.resolve(f.scope, "example/notes"))!;
    f.hooks.afterInstallationRead = async () => {
        f.replaceRow("example/notes", (row) => ({ ...row, revision: row.revision + 1 }));
    };
    expect(await f.resolver.isCurrent(first)).toBe(false);
    f.hooks.afterInstallationRead = undefined;
    f.setClock("2026-12-12T00:00:50Z");
    f.replaceRow("example/notes", (row) => ({
        ...row,
        observation: {
            observedAt: "2026-12-12T00:00:50Z",
            report: { ...row.observation!.report, build: { ...row.observation!.report.build, version: "1.3.0" } },
        },
    }));
    expect(await f.resolver.isCurrent(second)).toBe(false);
});

test("a delayed fence can observe one fresh heartbeat committed after its metadata snapshot", async () => {
    const f = await routingFixture();
    await f.add("example/notes");
    await f.review();
    f.setClock("2026-12-12T00:00:59Z");
    const route = (await f.resolver.resolve(f.scope, "example/notes"))!;
    f.reset();
    f.hooks.afterAuthorityRead = () => {
        f.hooks.afterAuthorityRead = undefined;
        f.setClock("2026-12-12T00:01:01Z");
        f.replaceRow("example/notes", (row) => ({
            ...row,
            revision: row.revision + 1,
            observation: { ...row.observation!, observedAt: "2026-12-12T00:01:00Z" },
        }));
    };
    expect(await f.resolver.isCurrent(route)).toBe(true);
    expect(f.calls).toEqual({ metadata: 2, selections: 0, source: 0, installation: 1, authority: 2 });
    const ready = (await f.resolver.resolve(f.scope, "example/notes"))!;
    f.setClock("2026-12-12T00:02:01Z");
    expect(await f.resolver.isCurrent(ready)).toBe(false);
    f.replaceRow("example/notes", (row) => ({
        ...row,
        revision: row.revision + 1,
        observation: { ...row.observation!, observedAt: "2026-12-12T00:02:01Z" },
        installation: { ...row.installation, status: "revoked" },
    }));
    expect(await f.resolver.isCurrent(ready)).toBe(false);
});
