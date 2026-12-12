import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { verifyStoredSourceReleaseJson } from "@bernouy/ulvia-sources";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import { sha256Digest } from "@bernouy/binary-media";

const compiled = resolve(
    import.meta.dir,
    "../../../../runtimes/ulvia-cli/dist/bootstrap/sources/repository/definition.json",
);
const publicCapabilities = new Set([
    "repository-info",
    "bootstrap-recipes",
    "artifacts.list",
    "artifacts.search",
    "catalogue-list",
    "collection-catalogue",
    "catalogue-search",
    "namespace-get",
    "release-download",
    "asset-download",
    "publication-state",
]);

test("the official Registry release uses authenticated account operations and has no signing bindings", async () => {
    const artifact = await api();
    expect(artifact.release.version).toBe("2.0.0");
    expect(artifact.release.capabilities).toHaveLength(35);
    expect(artifact.bindings).toHaveLength(35);
    for (const capability of artifact.release.capabilities) {
        expect(capability.access).toBe(publicCapabilities.has(capability.id) ? "public" : "authenticated");
        expect(capability.bindings.every((binding) => binding.transport === "http")).toBe(true);
        expect(JSON.stringify(capability.input)).not.toContain('"proof"');
        expect(JSON.stringify(capability.input)).not.toContain('"publicKey"');
        expect(JSON.stringify(capability.bindings)).not.toContain("x-repository-proof");
    }
    expect(artifact.release.capabilities.some(({ id }) => id === "namespace-rotate" || id === "namespace-revoke")).toBe(
        false,
    );
});

test("Registry SDK generation pins the reviewed collection-lifecycle release digest", async () => {
    const artifact = await api();
    expect(artifact.digest).toBe("sha256:3613ad050d6f4358009d2fd9b23b5af9179ce8234ea61053f892632395aab5c5");
});

async function api() {
    const bytes = Buffer.from((await readFile(compiled, "utf8")).trim());
    const source = await verifyStoredSourceReleaseJson(bytes, await sha256Digest(bytes), { get: async () => null });
    return (await sourceExecutionProjection(source)).api;
}
