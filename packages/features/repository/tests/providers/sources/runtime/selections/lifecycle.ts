import { expect } from "bun:test";
import { sha256Digest } from "@bernouy/binary-media";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { SourceSelectionStore } from "@bernouy/repository/sources/runtime";
import type { selectionFixture } from "./fixture";
import { grants } from "./fixture";

export async function selectionLifecycle(
    store: SourceSelectionStore,
    f: Pick<Awaited<ReturnType<typeof selectionFixture>>, "scope" | "selections" | "store" | "reference" | "setClock">,
) {
    expect(await store.get(f.scope)).toBeNull();
    expect(await store.current(f.scope)).toBeNull();
    const first = await store.replace(f.scope, f.selections, 0, grants);
    expect(first.state.revision).toBe(1);
    expect(await store.current(f.scope)).toEqual({
        ...f.scope,
        revision: 1,
        stateDigest: await sha256Digest(new TextEncoder().encode(canonicalizeIJson(first.state))),
    });
    expect(first.state.selections).toEqual(f.selections);
    expect(first.state.review.installations[0]!.authorityDigest).toBe(
        (await f.store.get(f.reference))!.authorityDigest,
    );
    expect(first.state.review.planDigest).toBe(
        await sha256Digest(new TextEncoder().encode(canonicalizeIJson(first.plan))),
    );
    expect(first.plan.runtimeReadiness).toBe("not-evaluated");
    expect(Object.isFrozen(first.state.review)).toBe(true);
    await expect(store.replace(f.scope, f.selections, 0, grants)).rejects.toThrow("REVISION_CONFLICT");
    expect(await store.get(f.scope)).toEqual(first.state);
    const forbidden = {
        default: "allow-selected" as const,
        denied: [{ sourceId: "example/notes", capabilityId: "notes.available" }],
    };
    f.setClock("2026-12-12T00:00:01Z");
    const changed = await store.replace(f.scope, f.selections, 1, forbidden);
    expect(changed.state.revision).toBe(2);
    expect(changed.state.review.planDigest).not.toBe(first.state.review.planDigest);
    expect(changed.plan.authority.capabilities).toEqual([]);
    expect(changed.state.grants).toEqual(forbidden);
    f.setClock("2026-12-12T00:00:00Z");
    await expect(store.replace(f.scope, [], 2, grants)).rejects.toThrow("CLOCK_PREDATES");
    expect(await store.get(f.scope)).toEqual(changed.state);
    f.setClock("2026-12-12T00:00:02Z");
    const removed = await store.replace(f.scope, [], 2, grants);
    expect(removed.state.revision).toBe(3);
    expect(removed.state.review.installations).toEqual([]);
    expect(removed.plan.authority.sources).toEqual([]);
}
