import { expect, test } from "bun:test";
import { planSourceSelections } from "@bernouy/ulvia-sources/runtime";
import { scope, selectionFixture } from "./fixture";

test("native selection resolves exact aliases and dependencies without a second artifact admission", async () => {
    const f = await selectionFixture();
    const parent = await f.add("example/base", {}, false);
    await f.add("example/implementation", {
        capabilities: [],
        extends: {
            sourceId: parent.release.sourceId,
            version: parent.release.version,
            digest: parent.digest,
        },
    });
    await f.add("example/consumer", {
        requires: [
            {
                sourceId: parent.release.sourceId,
                capabilityId: "notes.available",
                versionRange: "^1.0.0",
                optional: false,
            },
        ],
    });
    f.available.delete(`${parent.release.sourceId}\0${parent.release.version}`);
    const hashes = spyDigest();
    try {
        const plan = await planSourceSelections(scope, f.selections, f.context);
        expect(plan.format).toBe("ulvia-source-selection-plan/v1");
        expect(plan.runtimeReadiness).toBe("not-evaluated");
        expect(plan.dependencies[0]?.present).toBe(true);
        expect(plan.authority.sources.map(({ source, installationId }) => [source.sourceId, installationId])).toEqual([
            ["example/consumer", "retained-installation"],
            ["example/implementation", "retained-installation"],
        ]);
        const target = plan.authority.capabilities[plan.authority.machine[0]!.target]!;
        expect(target.requested).toEqual({
            sourceId: parent.release.sourceId,
            version: parent.release.version,
            digest: parent.digest,
        });
        expect(target.source.sourceId).toBe("example/implementation");
        expect(target.owner).toEqual(target.requested);
        expect(f.reads).toHaveLength(3);
        expect(new Set(f.reads).size).toBe(3);
        expect(hashes.calls()).toBe(0);
        expect(Object.isFrozen(plan.authority.capabilities)).toBe(true);
    } finally {
        hashes.restore();
    }
});

import { spyOn } from "bun:test";
function spyDigest() {
    const spy = spyOn(crypto.subtle, "digest");
    return { calls: () => spy.mock.calls.length, restore: () => spy.mockRestore() };
}

test("foreign scopes, old coordinates and unapproved installation aliases refuse before Source reads", async () => {
    const f = await selectionFixture();
    await f.add("example/notes");
    const selection = f.selections[0]!;
    for (const patch of [
        { instanceId: "cms:foreign" },
        { siteId: "foreign" },
        { contractId: selection.sourceId },
        { sourceId: undefined },
        { installationId: "unknown" },
    ]) {
        await expect(planSourceSelections(scope, [{ ...selection, ...patch }], f.context)).rejects.toThrow();
        expect(f.reads).toHaveLength(0);
    }
    await expect(
        planSourceSelections(scope, f.selections, {
            ...f.context,
            installations: f.installations.map((entry) => ({ ...entry, instanceId: "cms:foreign" })),
        }),
    ).rejects.toThrow("another instance");
    expect(f.reads).toHaveLength(0);
    await expect(planSourceSelections(scope, [selection, selection], f.context)).rejects.toThrow("Duplicate");
    expect(f.reads).toHaveLength(0);
});

test("shared parent APIs are ambiguous; absent or withdrawn selected releases cannot become authority", async () => {
    const f = await selectionFixture();
    const parent = await f.add("example/base", {}, false);
    for (const name of ["example/first", "example/second"]) {
        await f.add(name, {
            capabilities: [],
            extends: { sourceId: parent.release.sourceId, version: parent.release.version, digest: parent.digest },
        });
    }
    await expect(planSourceSelections(scope, f.selections, f.context)).rejects.toThrow("ambiguous");
    const one = [f.selections[0]!];
    f.available.clear();
    await expect(planSourceSelections(scope, one, f.context)).rejects.toThrow("withdrawn");
    await expect(
        planSourceSelections(scope, one, { ...f.context, sources: { ...f.context.sources, get: async () => null } }),
    ).rejects.toThrow("unavailable");
});

test("planning snapshots caller installation and grant data before asynchronous metadata reads", async () => {
    const f = await selectionFixture();
    await f.add("example/notes");
    const pending = planSourceSelections(scope, f.selections, f.context);
    Reflect.set(f.installations[0]!, "status", "revoked");
    f.selections.length = 0;
    const plan = await pending;
    expect(plan.selections).toHaveLength(1);
    expect(plan.authority.sources).toHaveLength(1);
    expect(Object.isFrozen(f.installations[0]!)).toBe(false);
});
