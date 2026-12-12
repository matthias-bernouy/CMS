import { expect, spyOn, test } from "bun:test";
import { compileSourceDescriptions, createSourceImplementationArtifact } from "@bernouy/ulvia-sdk/build";
import { createSource } from "@bernouy/ulvia-sdk/runtime";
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
    expect(execution.implementations[0]?.digest).toBe((await sourceExecutionProjection(build.source)).api.digest);
    expect(() => sourceBuild({ ...build })).toThrow("code-owned build");
    expect(build.source.release.hostname).toBe("notes.example.cluster");
    expect((await sourceExecutionProjection(build.source)).api.release.capabilities).toHaveLength(2);
    expect(build.source.canonicalJson).not.toContain('"providerId"');
    expect(Object.keys(build)).toEqual(["source", "dependencies"]);
    expect(() =>
        createSource(
            { ...build },
            { notes: { read: () => "", write: () => {} } },
            {
                scope: { siteId: "site-source", instanceId: "instance:source" },
                authenticate: async () => null,
                authorize: async () => true,
            },
        ),
    ).toThrow("code-owned build");
});

test("a source-only connection change changes its digest without changing its API projection", async () => {
    const first = (await compileSourceDescriptions([notesSource("https://first.example.com")]))[0]!;
    const second = (await compileSourceDescriptions([notesSource("https://second.example.com")]))[0]!;
    expect(first.digest).not.toBe(second.digest);
    expect((await sourceExecutionProjection(first)).api.digest).toBe(
        (await sourceExecutionProjection(second)).api.digest,
    );
});

test("runtime artifact creation captures caller arrays and code claims before asynchronous verification", async () => {
    const build = await compileNotes();
    const execution = sourceBuild(build);
    const sources = [build.source];
    const claim = execution.implementations[0]!;
    const pending = createSourceImplementationArtifact(execution, sources);
    sources.length = 0;
    expect(Reflect.set(claim, "version", "9.0.0")).toBe(true);
    try {
        const artifact = await pending;
        expect(artifact.sources).toHaveLength(1);
        expect(artifact.implementations[0]?.version).toBe("1.0.0");
        expect(artifact.implementations[0]?.sourceDigest).toBe(build.source.digest);
    } finally {
        Reflect.set(claim, "version", "1.0.0");
    }
});
