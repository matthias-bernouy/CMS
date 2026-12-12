import { expect, test } from "bun:test";
import { sha256Digest } from "@bernouy/binary-media";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { defineSource, implementSource } from "@bernouy/ulvia-sdk";
import { compileSource, createSourceArtifact } from "@bernouy/ulvia-sdk/build";
import { loadSource, createSource } from "@bernouy/ulvia-sdk/runtime";
import { signProviderInvocationToken, verifyProviderInvocationToken } from "@bernouy/cms-gateway/protocol";
import { compileNotes, notesSource } from "./support";

test("a shipped Source artifact loads and serves signed calls without authored IO or Zod compilation", async () => {
    const built = await compileNotes();
    const artifact = await createSourceArtifact(built);
    const definition = notesSource();
    let projections = 0;
    let reads = 0;
    const source = defineSource({
        ...definition,
        documents: new URL("file:///missing-source-artifact-documents/"),
        fixtures: [
            {
                id: "unused",
                mediaType: "text/plain",
                get bytes(): never {
                    throw new Error("No fixture IO");
                },
            },
        ],
        capabilities: [
            {
                ...definition.capabilities[0]!,
                get input(): never {
                    throw new Error("No Zod compilation");
                },
            },
            definition.capabilities[1]!,
        ],
    });
    const loaded = await loadSource(
        implementSource(source, {
            services: (dependencies: { text: string }) => {
                projections++;
                return {
                    notes: {
                        read: () => {
                            reads++;
                            return dependencies.text;
                        },
                        write: () => {},
                    },
                };
            },
        }),
        artifact,
    );
    expect(loaded.source.digest).toBe(built.source.digest);
    expect({ projections, reads }).toEqual({ projections: 0, reads: 0 });
    const secret = "source-artifact-test-secret-".repeat(4);
    const now = Math.floor(Date.now() / 1000);
    const claims = {
        version: 1 as const,
        requestId: crypto.randomUUID(),
        instanceId: "instance:artifact",
        contractId: source.sourceId,
        contractVersion: source.version,
        capabilityId: "notes.read",
        issuedAt: now,
        expiresAt: now + 20,
    };
    const runtime = createSource(
        loaded,
        { text: "loaded" },
        {
            scope: { siteId: "site-artifact", instanceId: claims.instanceId },
            authenticate: async (request) => ({
                siteId: "site-artifact",
                providerId: source.sourceId,
                claims: verifyProviderInvocationToken(request.headers.get("authorization")!.slice(7), secret),
            }),
            authorize: async () => true,
        },
    );
    const response = await runtime.fetch(
        new Request("https://notes.example.com/notes", {
            headers: {
                authorization: `Bearer ${signProviderInvocationToken(secret, claims)}`,
                "x-ulvia-request-id": claims.requestId,
            },
        }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ text: "loaded" });
    expect(reads).toBe(1);
});

test("Source artifact loading preserves exact parent order and inherited execution support", async () => {
    const parent = notesSource();
    const child = defineSource({
        ...parent,
        sourceId: "example/special-notes",
        extends: parent,
        capabilities: [
            {
                ...parent.capabilities[0]!,
                id: "notes.status",
                bindings: parent.capabilities[0]!.bindings.map((binding) => ({ ...binding, path: "/status" })),
            },
        ],
    });
    const binding = implementSource(child);
    const built = await compileSource(binding);
    const artifact = await createSourceArtifact(built);
    expect(artifact.sources.map(({ canonicalJson }) => JSON.parse(canonicalJson).sourceId)).toEqual([
        parent.sourceId,
        child.sourceId,
    ]);
    expect((await loadSource(binding, artifact)).source.digest).toBe(built.source.digest);
    expect(() => createSourceArtifact({ ...built })).toThrow("code-owned build");
});

test("Source artifact loading rejects corrupt metadata and unsupported code before projecting services", async () => {
    const built = await compileNotes();
    const artifact = await createSourceArtifact(built);
    let projections = 0;
    const binding = implementSource(notesSource(), {
        services: () => {
            projections++;
            return { notes: { read: () => "", write: () => {} } };
        },
    });
    for (const invalid of [
        {},
        { ...artifact, kind: "ulvia-sdk-source-runtime/v2" },
        { ...artifact, sources: [...artifact.sources, artifact.sources[0]] },
        { ...artifact, sources: [{ ...artifact.sources[0], digest: `sha256:${"a".repeat(64)}` }] },
        { ...artifact, implementations: [{ ...artifact.implementations[0], version: "9.0.0" }] },
    ]) {
        await expect(loadSource(binding, invalid)).rejects.toThrow();
    }
    const unsupported = implementSource(
        defineSource({ ...notesSource(), capabilities: [notesSource().capabilities[0]!] }),
    );
    await expect(loadSource(unsupported, artifact)).rejects.toThrow("coverage");
    expect(projections).toBe(0);
});

test("Source artifact policy cannot weaken a code-owned dependency while retaining its API digest", async () => {
    const requirement = {
        sourceId: "example/dependency",
        capabilityId: "notes.read",
        versionRange: "^1.0.0",
        optional: false,
    };
    const source = defineSource({ ...notesSource(), requires: [requirement] });
    const binding = implementSource(source);
    const dependency = defineSource({ ...notesSource(), sourceId: requirement.sourceId });
    const artifact = structuredClone(await createSourceArtifact(await compileSource(binding, [dependency])));
    const metadata = artifact.sources.find(
        ({ canonicalJson }) => JSON.parse(canonicalJson).sourceId === source.sourceId,
    )!;
    const value = JSON.parse(metadata.canonicalJson);
    value.requires[0].optional = true;
    const canonicalJson = canonicalizeIJson(value);
    const digest = await sha256Digest(new TextEncoder().encode(canonicalJson));
    Object.assign(metadata, { canonicalJson, digest });
    Object.assign(artifact.implementations[0]!, { sourceDigest: digest });
    await expect(loadSource(binding, artifact)).rejects.toThrow("dependency policy differs");
});

test("standalone Source loading rejects extra declared authority absent from its code-owned definition", async () => {
    const binding = implementSource(notesSource());
    const artifact = structuredClone(await createSourceArtifact(await compileSource(binding)));
    const metadata = artifact.sources[0]!;
    const value = JSON.parse(metadata.canonicalJson);
    value.requires.push({ sourceId: "example/extra", capabilityId: "read", versionRange: "^1.0.0", optional: true });
    const canonicalJson = canonicalizeIJson(value);
    const digest = await sha256Digest(new TextEncoder().encode(canonicalJson));
    Object.assign(metadata, { canonicalJson, digest });
    Object.assign(artifact.implementations[0]!, { sourceDigest: digest });
    await expect(loadSource(binding, artifact)).rejects.toThrow("differs from code-owned policy");
});
