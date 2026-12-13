import { expect, test } from "bun:test";
import { createSourceArtifact, createSourceImplementationArtifact } from "@bernouy/ulvia-sdk/build";
import { loadSourceImplementations } from "@bernouy/ulvia-sdk/runtime";
import { implementSource } from "@bernouy/ulvia-sdk";
import { compileNotes, notesSource } from "../../sources/support";

test("retained aggregate artifact creation snapshots mutable host arrays and claims before verification", async () => {
    const native = await compileNotes();
    const execution = await loadSourceImplementations(
        [implementSource(notesSource()).implementation],
        await createSourceArtifact(native),
    );
    const sources = [native.source];
    const claim = execution.implementations[0]!;
    const pending = createSourceImplementationArtifact(execution, sources);
    sources.length = 0;
    expect(Reflect.set(claim, "version", "9.0.0")).toBe(true);
    try {
        const artifact = await pending;
        expect(artifact.sources).toHaveLength(1);
        expect(artifact.implementations[0]?.version).toBe("1.0.0");
        expect(artifact.implementations[0]?.sourceDigest).toBe(native.source.digest);
        expect(Object.hasOwn(artifact.implementations[0]!, "apiDigest")).toBe(false);
    } finally {
        Reflect.set(claim, "version", "1.0.0");
    }
});
