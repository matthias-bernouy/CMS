import { expect, spyOn, test } from "bun:test";
import { defineSource, implementSource } from "@bernouy/ulvia-sdk";
import { compileSource, createSourceArtifact } from "@bernouy/ulvia-sdk/build";
import { createSource, loadSource } from "@bernouy/ulvia-sdk/runtime";
import { signSourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import { compileNotes, notesSource } from "../support";
import { sourceBuild } from "../../../src/sources/plan";
import { sourceRuntimeFixture } from "../runtime/fixture";

test("mismatched Source/code identities refuse before hashing descriptions or projecting services", async () => {
    const root = notesSource();
    const other = defineSource({ ...root, sourceId: "example/other" });
    let projections = 0;
    const alternate = implementSource(other, {
        services: (_dependencies: {}) => {
            projections++;
            return { notes: { read: () => "", write: () => {} } };
        },
    });
    const invalid = { ...implementSource(root), implementation: alternate.implementation };
    const artifact = await createSourceArtifact(await compileNotes());
    const digest = spyOn(crypto.subtle, "digest");
    try {
        await expect(compileSource(invalid, [other])).rejects.toThrow("implementation identity");
        await expect(loadSource(invalid, artifact)).rejects.toThrow("implementation identity");
        expect(digest).not.toHaveBeenCalled();
        expect(projections).toBe(0);
    } finally {
        digest.mockRestore();
    }
});

test("three native Source levels retain every exact alias and declaring owner through artifact loading and execution", async () => {
    const base = notesSource();
    const middle = defineSource({ ...base, sourceId: "example/middle", extends: base, capabilities: [] });
    const leaf = defineSource({ ...base, sourceId: "example/leaf", extends: middle, capabilities: [] });
    const binding = implementSource(leaf);
    const build = await loadSource(binding, await createSourceArtifact(await compileSource(binding)));
    const execution = sourceBuild(build);
    expect(execution.view.lineage.map(({ release }) => release.sourceId)).toEqual([
        leaf.sourceId,
        middle.sourceId,
        base.sourceId,
    ]);
    for (const entry of execution.plan) {
        expect(entry.requests).toEqual(
            execution.view.lineage.map(({ release, digest }) => ({
                contractId: release.sourceId,
                version: release.version,
                digest,
            })),
        );
        expect(
            execution.view.capabilities.find(({ definition }) => definition.id === entry.capability.id)!.owner.sourceId,
        ).toBe(base.sourceId);
    }
    const secret = "three-level-native-plan-test-key-with-adequate-length";
    const f = await sourceRuntimeFixture(build, secret);
    let reads = 0;
    const runtime = await createSource(
        build,
        {
            notes: {
                read: () => {
                    reads++;
                    return "native";
                },
                write: () => {},
            },
        },
        f.options,
    );
    for (const id of [base.sourceId, middle.sourceId, leaf.sourceId]) {
        const claims = f.claims("notes.read", { requested: f.reference(id) });
        const response = await runtime.fetch(
            new Request("https://notes.example.com/notes", {
                headers: {
                    authorization: `Bearer ${signSourceInvocationToken(secret, claims)}`,
                    "x-ulvia-request-id": claims.requestId,
                },
            }),
        );
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ text: "native" });
    }
    expect(reads).toBe(3);
});

test("native route overlaps refuse before any runtime service projection", async () => {
    const base = notesSource();
    let projections = 0;
    const source = defineSource({
        ...base,
        capabilities: [base.capabilities[0], { ...base.capabilities[0], id: "notes.other" }],
    });
    const binding = implementSource(source, {
        services: (_dependencies: {}) => {
            projections++;
            return { notes: { read: () => "", write: () => {} } };
        },
    });
    await expect(compileSource(binding)).rejects.toThrow("overlapping HTTP routes");
    expect(projections).toBe(0);
});
