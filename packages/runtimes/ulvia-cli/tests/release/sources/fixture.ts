import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { admitSourceRelease } from "@bernouy/ulvia-sources";
import { sourceFixture } from "../../../../../features/repository/tests/providers/sources/releases/fixture";

export async function sourceFilesFixture() {
    const root = await mkdtemp(join(tmpdir(), "ulvia-source-files-"));
    const directory = join(root, "notes");
    const original = await sourceFixture();
    const fixture = new Blob(["declared immutable fixture"]);
    const asset = {
        id: "image.sample.bin",
        mediaType: "application/octet-stream",
        byteLength: fixture.size,
        digest: `sha256:${createHash("sha256")
            .update(new Uint8Array(await fixture.arrayBuffer()))
            .digest("hex")}` as const,
    };
    const document = original.documentationAssets![0]!;
    const source = await admitSourceRelease(
        {
            ...original.release,
            documentation: original.release.documentation!.map((doc) => ({ ...doc, path: `nested/${doc.path}` })),
            capabilities: original.release.capabilities.map((cap) => ({
                ...cap,
                output: { type: "binary", maxBytes: 1024 },
                mocks: [{ id: "sample", input: {}, outcome: { kind: "success", output: { assetId: asset.id } } }],
                bindings: cap.bindings.map((binding) => ({
                    ...binding,
                    response: { ...binding.response, contentTypes: ["application/octet-stream"] },
                })),
                ...(cap.docs ? { docs: cap.docs.map((path) => `nested/${path}`) } : {}),
            })),
            fixtureAssets: [asset],
        },
        { get: async () => null },
        [
            { id: "docs/nested/overview.md", bytes: document.bytes },
            { id: asset.id, bytes: fixture },
        ],
    );
    const files = new Map([
        ["definition.json", new Blob([source.canonicalJson])],
        ["docs/nested/overview.md", document.bytes],
        ["fixtures/image.sample.bin", fixture],
    ]);
    for (const [path, bytes] of files) {
        const target = join(directory, path);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, new Uint8Array(await bytes.arrayBuffer()));
    }
    return { root, directory, source, files, close: () => rm(root, { recursive: true, force: true }) };
}
