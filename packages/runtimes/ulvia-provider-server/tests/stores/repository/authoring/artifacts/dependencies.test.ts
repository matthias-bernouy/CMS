import { expect, test } from "bun:test";
import { artifactFixture, capabilitySourceSnapshot, dependentSourceSnapshot, sourceId } from "./fixtures";

test("Source preparation coalesces shared requirement metadata without loading documentation or fixture assets", async () => {
    const f = await artifactFixture();
    const original = globalThis.fetch;
    try {
        const source = JSON.parse(capabilitySourceSnapshot());
        const capability = JSON.parse(source.files[1].content);
        source.files.push({
            path: "capabilities/queries/other.json",
            content: JSON.stringify({
                ...capability,
                id: "other",
                bindings: [{ ...capability.bindings[0], path: "/other" }],
            }),
        });
        const prepared = await f.artifacts.prepareArtifact("source", JSON.stringify(source));
        await f.artifacts.publishArtifact("source", prepared.preparationId, prepared.digest);
        const snapshot = JSON.parse(dependentSourceSnapshot(prepared.digest));
        const manifest = JSON.parse(snapshot.files[0].content);
        manifest.requires = ["read", "other"].map((capabilityId) => ({
            sourceId,
            capabilityId,
            versionRange: "^1.0.0",
            optional: false,
        }));
        snapshot.files[0].content = JSON.stringify(manifest);
        let catalogue = 0;
        let metadata = 0;
        let assets = 0;
        globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
            const path = String(input);
            if (path.endsWith("/v1/catalogue")) {
                catalogue++;
            }
            if (path.includes("/v1/releases/source/")) {
                metadata++;
            }
            if (path.includes("/v1/assets/")) {
                assets++;
            }
            return original(input, init);
        }, original);
        await f.artifacts.prepareArtifact("source", JSON.stringify(snapshot));
        expect({ catalogue, metadata, assets }).toEqual({ catalogue: 1, metadata: 1, assets: 0 });
        expect(await f.contracts.get(sourceId, "1.0.0")).toBeNull();
    } finally {
        globalThis.fetch = original;
        await f.close();
    }
});

test("unresolved Source requirements refuse preparation and dependency transport remains a technical error", async () => {
    const f = await artifactFixture();
    const original = globalThis.fetch;
    try {
        await expect(
            f.artifacts.prepareArtifact("source", dependentSourceSnapshot(`sha256:${"0".repeat(64)}`)),
        ).rejects.toThrow("requirement is unavailable");
        globalThis.fetch = Object.assign(
            async (input: RequestInfo | URL, init?: RequestInit) =>
                String(input).endsWith("/v1/catalogue") ? new Response(null, { status: 503 }) : original(input, init),
            original,
        );
        await expect(
            f.artifacts.prepareArtifact("source", dependentSourceSnapshot(`sha256:${"0".repeat(64)}`)),
        ).rejects.toThrow("temporarily unavailable");
        expect(await f.application.service.reads.catalogue({ kind: "source", limit: 10 })).toMatchObject({
            releases: [],
        });
    } finally {
        globalThis.fetch = original;
        await f.close();
    }
});

test("Source preparation validates exact parent pins and rejects inherited capability redeclarations", async () => {
    const f = await artifactFixture();
    try {
        const parent = await f.artifacts.prepareArtifact("source", capabilitySourceSnapshot());
        await f.artifacts.publishArtifact("source", parent.preparationId, parent.digest);
        const child = JSON.parse(capabilitySourceSnapshot());
        const definition = JSON.parse(child.files[0].content);
        definition.sourceId = "community/notes.special";
        definition.hostname = "notes--dspecial.community.cluster";
        definition.extends = { sourceId, version: "1.0.0", digest: parent.digest };
        child.files[0].content = JSON.stringify(definition);
        await expect(f.artifacts.prepareArtifact("source", JSON.stringify(child))).rejects.toThrow(
            "cannot redeclare an inherited",
        );
        const capability = JSON.parse(child.files[1].content);
        capability.id = "child-read";
        capability.bindings[0].path = "/child-read";
        child.files[1].content = JSON.stringify(capability);
        const prepared = await f.artifacts.prepareArtifact("source", JSON.stringify(child));
        expect(await f.artifacts.publishArtifact("source", prepared.preparationId, prepared.digest)).toMatchObject({
            sourceId: "community/notes.special",
        });
        expect(await f.contracts.get(sourceId, "1.0.0")).toBeNull();
    } finally {
        await f.close();
    }
});
