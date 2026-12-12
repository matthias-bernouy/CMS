import { expect, test } from "bun:test";
import { compileSourceDescriptions } from "@bernouy/ulvia-sdk/build";
import { createSource, sourceExecutionManifest } from "@bernouy/ulvia-sdk/provider";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import { compileNotes, notesSource } from "./support";

test("source descriptions publish connection and API as one canonical release without executing services", async () => {
    const build = await compileNotes();
    expect(build.source.release.kind).toBe("source");
    const execution = sourceExecutionManifest(build);
    expect(execution.manifest.source?.digest).toBe(build.source.digest);
    expect(execution.manifest.implementations[0]?.digest).toBe(sourceExecutionProjection(build.source).api.digest);
    expect(() => sourceExecutionManifest({ ...build })).toThrow("code-owned build");
    expect(build.source.release.hostname).toBe("notes.example.cluster");
    expect(sourceExecutionProjection(build.source).api.release.capabilities).toHaveLength(2);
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
    expect(sourceExecutionProjection(first).api.digest).toBe(sourceExecutionProjection(second).api.digest);
});
