import { expect, test } from "bun:test";
import { WorkflowEventMetadataCache } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/recovery/workflows/native/cache";
import type { EventDefinition } from "@bernouy/cms-events";

const declaration = (): EventDefinition => ({
    id: "a".repeat(64),
    owner: { siteId: "site", installationId: "installed", namespace: "example/events" },
    declaringContract: { contractId: "example/events", version: "1.0.0", digest: `sha256:${"b".repeat(64)}` },
    eventType: "changed",
    version: "1.0.0",
    digest: `sha256:${"c".repeat(64)}`,
    schema: { type: "boolean" },
    sensitive: false,
    retired: false,
    createdAt: "2026-12-13T00:00:00.000Z",
});
test("workflow declaration metadata coalesces loads, stays immutable and uses complete caller-owned keys", async () => {
    const cache = new WorkflowEventMetadataCache();
    let loads = 0;
    const load = async () => {
        loads++;
        return declaration();
    };
    const [a, b] = await Promise.all([cache.get("epoch", "source-a", load), cache.get("epoch", "source-a", load)]);
    expect(a).toBe(b);
    expect(Object.isFrozen(a)).toBe(true);
    expect(Object.isFrozen(a.owner)).toBe(true);
    await cache.get("epoch", "source-b", load);
    await cache.get("epoch", "source-a", load);
    expect(loads).toBe(2);
    await cache.get("new-epoch", "source-a", load);
    expect(loads).toBe(3);
});
test("workflow metadata caches bound entries and bytes without retaining oversized declarations", async () => {
    const cache = new WorkflowEventMetadataCache({ entries: 2, bytes: 2048, pending: 2 });
    let loads = 0;
    const load = async () => {
        loads++;
        return declaration();
    };
    for (const key of ["a", "b", "a", "c", "b"]) {
        await cache.get("epoch", key, load);
    }
    expect(loads).toBe(4);
    const large = async () => {
        loads++;
        return { ...declaration(), schema: { type: "string" as const, enum: ["x".repeat(4096)] } };
    };
    await cache.get("epoch", "large", large);
    await cache.get("epoch", "large", large);
    expect(loads).toBe(6);
    await cache.get("epoch", "b", load);
    expect(loads).toBe(6);
});
test("old-epoch pending fills cannot populate a new generation or escape the global pending bound", async () => {
    const cache = new WorkflowEventMetadataCache({ entries: 2, bytes: 2048, pending: 1 });
    let release!: () => void;
    const pending = cache.get("old", "a", async () => {
        await new Promise<void>((resolve) => {
            release = resolve;
        });
        return declaration();
    });
    await Promise.resolve();
    await expect(cache.get("new", "b", async () => declaration())).rejects.toHaveProperty("code", "CORE_UNAVAILABLE");
    release();
    await pending;
    let loads = 0;
    await cache.get("new", "b", async () => {
        loads++;
        return declaration();
    });
    expect(loads).toBe(1);
    await expect(
        cache.get("new", "failed", async () => {
            throw new Error("Unavailable declaration");
        }),
    ).rejects.toThrow("Unavailable declaration");
    await cache.get("new", "failed", async () => {
        loads++;
        return declaration();
    });
    expect(loads).toBe(2);
});

test("combined metadata bytes evict old declarations independently of the entry limit", async () => {
    const cache = new WorkflowEventMetadataCache({ entries: 8, bytes: 1400, pending: 2 });
    let loads = 0;
    for (const key of ["a", "b", "a", "c", "b"]) {
        await cache.get("epoch", key, async () => {
            loads++;
            return declaration();
        });
    }
    expect(loads).toBe(4);
});
test("a late old-generation load cannot evict the new generation's cached declaration", async () => {
    const cache = new WorkflowEventMetadataCache({ entries: 1, bytes: 2048, pending: 2 });
    let release!: () => void;
    const old = cache.get("old", "same-source", async () => {
        await new Promise<void>((resolve) => {
            release = resolve;
        });
        return declaration();
    });
    await Promise.resolve();
    let loads = 0;
    const load = async () => {
        loads++;
        return declaration();
    };
    const current = await cache.get("new", "same-source", load);
    release();
    await old;
    expect(await cache.get("new", "same-source", load)).toBe(current);
    expect(loads).toBe(1);
});
