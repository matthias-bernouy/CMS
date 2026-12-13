import { sourceRuntimeFixture } from "./runtime/fixture";
import { expect, spyOn, test } from "bun:test";
import { compileSourceDescriptions, createSourceArtifact } from "@bernouy/ulvia-sdk/build";
import { createSource, loadSource } from "@bernouy/ulvia-sdk/runtime";
import { implementSource } from "@bernouy/ulvia-sdk";
import { sourceBuild } from "../../src/sources/plan";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import { compileNotes, notesSource } from "./support";
import { SOURCE_FIXTURE_LIMITS } from "@bernouy/ulvia-sources";

test("Source compilation refuses oversized fixtures before hashing any authored bytes", async () => {
    const source = notesSource();
    const digest = spyOn(crypto.subtle, "digest");
    try {
        await expect(
            compileSourceDescriptions([
                {
                    ...source,
                    fixtures: [
                        {
                            id: "sample.bin",
                            mediaType: "application/octet-stream",
                            bytes: new Uint8Array(SOURCE_FIXTURE_LIMITS.assetBytes + 1),
                        },
                    ],
                },
            ]),
        ).rejects.toThrow("build byte budget");
        expect(digest).not.toHaveBeenCalled();
    } finally {
        digest.mockRestore();
    }
});

test("description compilation emits only the Source identity without admitting a Contract artifact", async () => {
    const source = notesSource();
    const digest = spyOn(crypto.subtle, "digest");
    try {
        const [admission] = await compileSourceDescriptions([source]);
        expect(admission?.release.sourceId).toBe(source.sourceId);
        expect(digest).toHaveBeenCalledTimes(1);
    } finally {
        digest.mockRestore();
    }
});

test("source descriptions publish connection and API as one canonical release without executing services", async () => {
    const build = await compileNotes();
    expect(build.source.release.kind).toBe("source");
    const execution = sourceBuild(build);
    expect(Object.hasOwn(execution, "manifest")).toBe(false);
    expect(execution.view.digest).toBe(build.source.digest);
    expect(execution.claim.sourceDigest).toBe(build.source.digest);
    expect(Object.hasOwn(execution, "contracts")).toBe(false);
    expect(() => sourceBuild({ ...build })).toThrow("code-owned build");
    expect(build.source.release.hostname).toBe("notes.example.cluster");
    expect((await sourceExecutionProjection(build.source)).api.release.capabilities).toHaveLength(2);
    expect(build.source.canonicalJson).not.toContain('"providerId"');
    expect(Object.keys(build)).toEqual(["source", "dependencies"]);
    const fixture = await sourceRuntimeFixture(build, "integrity-source-test-key-with-adequate-length");
    await expect(
        createSource({ ...build }, { notes: { read: () => "", write: () => {} } }, fixture.options),
    ).rejects.toThrow("code-owned build");
});

test("a source-only connection change changes its digest without changing its API projection", async () => {
    const first = (await compileSourceDescriptions([notesSource("https://first.example.com")]))[0]!;
    const second = (await compileSourceDescriptions([notesSource("https://second.example.com")]))[0]!;
    expect(first.digest).not.toBe(second.digest);
    expect((await sourceExecutionProjection(first)).api.digest).toBe(
        (await sourceExecutionProjection(second)).api.digest,
    );
});

test("native runtime artifacts retain immutable Source support without a separate API digest", async () => {
    const build = await compileNotes();
    const execution = sourceBuild(build);
    const pending = createSourceArtifact(build);
    expect(Reflect.set(execution.claim, "version", "9.0.0")).toBe(false);
    const artifact = await pending;
    expect(artifact.sources).toHaveLength(1);
    expect(artifact.implementations[0]?.version).toBe("1.0.0");
    expect(artifact.implementations[0]?.sourceDigest).toBe(build.source.digest);
    expect(Object.hasOwn(artifact.implementations[0]!, "apiDigest")).toBe(false);
    expect(Reflect.set(artifact.implementations[0]!, "version", "9.0.0")).toBe(false);
});

test("native compilation, loading and mounting hash only Source metadata, without synthetic publications", async () => {
    const digest = spyOn(crypto.subtle, "digest");
    try {
        const build = await compileNotes();
        expect(digest).toHaveBeenCalledTimes(1);
        digest.mockClear();
        const artifact = await createSourceArtifact(build);
        expect(digest).not.toHaveBeenCalled();
        const loaded = await loadSource(implementSource(notesSource()), artifact);
        expect(digest).toHaveBeenCalledTimes(1);
        const fixture = await sourceRuntimeFixture(loaded, "native-source-plan-secret-with-adequate-length");
        digest.mockClear();
        let executed = 0;
        await createSource(
            loaded,
            {
                notes: {
                    read: () => {
                        executed++;
                        return "ready";
                    },
                    write: () => {},
                },
            },
            fixture.options,
        );
        expect(digest).not.toHaveBeenCalled();
        expect(executed).toBe(0);
        expect(fixture.reads).toEqual({ full: 0, metadata: 0 });
    } finally {
        digest.mockRestore();
    }
});
