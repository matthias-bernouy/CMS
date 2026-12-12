import { expect, test } from "bun:test";
import { InMemorySourceSelectionStore, SourceSelections } from "@bernouy/repository/sources/runtime";
import { selectionFixture, grants } from "./fixture";
import { selectionLifecycle } from "./lifecycle";

test("native selections persist explicit grants, review pins and revision CAS across reconstruction", async () => {
    const f = await selectionFixture();
    await selectionLifecycle(f.selectionStore, f);
    const restarted = new InMemorySourceSelectionStore(f.scope, f.dependencies, f.clock, f.records);
    expect(await restarted.get(f.scope)).toEqual(await f.selectionStore.get(f.scope));
});

test("competing complete selection replacements produce one winner", async () => {
    const f = await selectionFixture();
    const other = new InMemorySourceSelectionStore(f.scope, f.dependencies, f.clock, f.records);
    const outcomes = await Promise.allSettled([
        f.selectionStore.replace(f.scope, f.selections, 0, grants),
        other.replace(f.scope, [], 0, grants),
    ]);
    expect(outcomes.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect((await f.selectionStore.get(f.scope))?.revision).toBe(1);
});

test("changed installation approval refuses the proposal; observation refreshes do not change authority", async () => {
    const f = await selectionFixture();
    const store = new SourceSelections(
        f.scope,
        f.records,
        {
            capture: async (selections, policy) => {
                const snapshot = await f.dependencies.capture(selections, policy);
                await f.store.setStatus(f.reference, 1, "disabled");
                return snapshot;
            },
            isCurrent: (selections, pins) => f.dependencies.isCurrent(selections, pins),
        },
        f.clock,
    );
    await expect(store.replace(f.scope, f.selections, 0, grants)).rejects.toThrow("DEPENDENCIES_CHANGED");
    expect(await store.get(f.scope)).toBeNull();
    await f.store.setStatus(f.reference, 2, "enabled");
    const captured = await f.dependencies.capture(f.selections, grants);
    await f.store.recordObservation(f.reference, 3, { ...f.report, status: "unavailable" });
    expect(await f.dependencies.isCurrent(f.selections, captured.installations)).toBe(true);
    const selected = await f.selectionStore.replace(f.scope, f.selections, 0, grants);
    expect(selected.plan.runtimeReadiness).toBe("not-evaluated");
    f.setAvailable(false);
    expect(await f.dependencies.isCurrent(f.selections, captured.installations)).toBe(false);
    await expect(f.selectionStore.replace(f.scope, f.selections, 1, grants)).rejects.toThrow();
    expect(await f.selectionStore.get(f.scope)).toEqual(selected.state);
});

test("selection replacement captures mutable input and explicit policy before awaiting", async () => {
    const f = await selectionFixture();
    const selections = structuredClone(f.selections);
    const policy = {
        default: "allow-selected" as const,
        denied: [{ sourceId: "example/notes", capabilityId: "notes.available" }],
    };
    const pending = f.selectionStore.replace(f.scope, selections, 0, policy);
    selections[0]!.version = "9.0.0";
    policy.denied.length = 0;
    const { state, plan } = await pending;
    expect(state.selections).toEqual(f.selections);
    expect(state.grants.denied).toHaveLength(1);
    expect(plan.authority.capabilities).toEqual([]);
});
