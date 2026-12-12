import { expect, test } from "bun:test";
import { defineSource, implementSource } from "@bernouy/ulvia-sdk";
import { compileSource, createSourceArtifact } from "@bernouy/ulvia-sdk/build";
import { loadSource, createSource } from "@bernouy/ulvia-sdk/runtime";
import { signSourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import { sourceRuntimeFixture } from "./runtime/fixture";
import { notesSource } from "./support";

test("an alternative Source replaces inherited execution and survives exact shipped-artifact loading", async () => {
    const parent = notesSource();
    const source = defineSource({ ...parent, sourceId: "example/alternative", extends: parent, capabilities: [] });
    let projections = 0;
    const binding = implementSource(source, {
        handlers: {
            "notes.read": (dependencies: { text: string }) => {
                projections++;
                return () => ({ text: dependencies.text });
            },
            "notes.write": (_dependencies: { text: string }) => {
                projections++;
                return () => true;
            },
        },
    });
    const compiled = await compileSource(binding);
    expect(compiled.source.release.capabilities).toEqual([]);
    expect(projections).toBe(0);
    const loaded = await loadSource(binding, await createSourceArtifact(compiled));
    expect(projections).toBe(0);
    const secret = "alternative-source-test-secret-".repeat(4);
    let allowed = true;
    const fixture = await sourceRuntimeFixture(loaded, secret, { siteId: "site", instanceId: "instance" });
    const runtime = await createSource(
        loaded,
        { text: "alternative" },
        { ...fixture.options, authorize: async () => allowed },
    );
    expect(projections).toBe(2);
    const read = (contractId: string, instanceId = "instance") => {
        const claims = fixture.claims("notes.read", { instanceId, requested: fixture.reference(contractId) });
        return runtime.fetch(
            new Request("https://notes.example.com/notes", {
                headers: {
                    authorization: `Bearer ${signSourceInvocationToken(secret, claims)}`,
                    "x-ulvia-request-id": claims.requestId,
                },
            }),
        );
    };
    for (const id of [source.sourceId, parent.sourceId]) {
        const response = await read(id);
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ text: "alternative" });
    }
    expect((await read("other/notes")).ok).toBe(false);
    expect((await read(source.sourceId, "foreign-instance")).ok).toBe(false);
    allowed = false;
    expect((await read(source.sourceId)).ok).toBe(false);
});

test("alternative Source coverage refuses missing or extra inherited handlers before service projection", async () => {
    const parent = notesSource();
    const source = defineSource({ ...parent, sourceId: "example/alternative", extends: parent, capabilities: [] });
    let projections = 0;
    const factory = () => {
        projections++;
        return () => ({ text: "unused" });
    };
    for (const handlers of [
        { "notes.read": factory },
        { "notes.read": factory, "notes.write": factory, extra: factory },
    ]) {
        await expect(compileSource(implementSource(source, { handlers } as never))).rejects.toThrow("Handler table");
    }
    expect(projections).toBe(0);
});
