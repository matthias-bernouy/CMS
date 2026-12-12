import { expect, spyOn, test } from "bun:test";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { LocalArtifactFiles } from "@bernouy/repository/repository/filesystem";
import { LocalSourceReleases } from "@bernouy/repository/sources";
import { bundledBootstrapSources } from "../../../src/runtime/instances/system/bootstrap";
import { loadSystemArtifacts } from "../../../src/runtime/instances/system/artifacts";

const snapshot = resolve(import.meta.dir, "../../../dist/bootstrap");

test("loads the complete official profile and documentation from immutable files without network", async () => {
    const network = spyOn(globalThis, "fetch").mockImplementation(async () => {
        throw new Error("Bootstrap must not contact a Repository");
    });
    try {
        const sources = bundledBootstrapSources(snapshot);
        const loaded = await loadSystemArtifacts(sources.providers);
        expect(loaded.plan.manifest.providerId).toBe("ulvia/primary-provider");
        expect(loaded.contracts.length).toBeGreaterThan(0);
        const documented = loaded.contracts.filter(({ release }) => release.documentation?.length);
        expect(documented.length).toBeGreaterThan(0);
        expect(
            documented.every(({ release }) =>
                loaded.plan.contracts.some((pin) => pin.contractId === release.contractId),
            ),
        ).toBe(true);
        expect(Object.keys(sources)).toEqual(["providers"]);
        expect((await loadSystemArtifacts(sources.providers)).plan).toEqual(loaded.plan);
        await expect(
            sources.providers.get({
                ...(await sources.providers.list("contract"))[0]!,
                digest: `sha256:${"0".repeat(64)}`,
            }),
        ).rejects.toThrow("reference mismatch");
        expect(network).not.toHaveBeenCalled();
    } finally {
        network.mockRestore();
    }
}, 30_000);

test("missing snapshot and corrupt declared documentation fail without a remote fallback", async () => {
    const root = await mkdtemp(join(tmpdir(), "bundled-bootstrap-"));
    const network = spyOn(globalThis, "fetch").mockImplementation(async () => {
        throw new Error("No network fallback");
    });
    try {
        let sources = bundledBootstrapSources(root);
        await expect(loadSystemArtifacts(sources.providers)).rejects.toThrow("ENOENT");
        await cp(snapshot, root, { recursive: true });
        sources = bundledBootstrapSources(root);
        const entries = await sources.providers.list("contract");
        const entry = entries.find(({ id, version }) => id === "ulvia/cms.content")!;
        const bytes = await sources.providers.get(entry);
        const canonical = new TextDecoder().decode(bytes);
        const release = JSON.parse(canonical);
        const document = release.documentation[0];
        const source = await new LocalSourceReleases(root).get(entry.id, entry.version);
        const file = new LocalArtifactFiles(root).fixtureBlob(
            source!.canonicalJson,
            `docs/${document.path}`,
            "sources",
        );
        await Bun.write(file, "corrupt");
        await expect(loadSystemArtifacts(sources.providers)).rejects.toThrow();
        expect(network).not.toHaveBeenCalled();
    } finally {
        network.mockRestore();
        await rm(root, { recursive: true, force: true });
    }
}, 30_000);
