import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { prepareSourceBundle } from "repository/repository/authoring/resources/source/source";
import { sourceFixture } from "../../../providers/sources/releases/fixture";

test("complete SDK exports and authored fragments produce the same canonical Source and document bytes", async () => {
    const root = await mkdtemp("/tmp/native-source-bundles-");
    try {
        const source = await sourceFixture();
        await mkdir(join(root, "docs"));
        await writeFile(join(root, "docs/overview.md"), await source.documentationAssets![0]!.bytes.text());
        await writeFile(join(root, "definition.json"), source.canonicalJson);
        const reader = { get: async () => null };
        const full = await prepareSourceBundle(root, reader);
        const { capabilities, documentation: _documents, ...definition } = source.release;
        await writeFile(join(root, "definition.json"), JSON.stringify(definition));
        await mkdir(join(root, "capabilities"));
        await writeFile(join(root, "capabilities/read.json"), JSON.stringify(capabilities[0]));
        const fragments = await prepareSourceBundle(root, reader);
        expect(fragments.admission.canonicalJson).toBe(full.admission.canonicalJson);
        expect(fragments.admission.digest).toBe(source.digest);
        expect(await fragments.admission.documentationAssets![0]!.bytes.text()).toBe(
            await source.documentationAssets![0]!.bytes.text(),
        );
        await writeFile(join(root, "definition.json"), source.canonicalJson);
        await expect(prepareSourceBundle(root, reader)).rejects.toThrow("cannot also declare");
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test("a symbolic capability fragment root refuses before admitting an outside Source", async () => {
    const root = await mkdtemp("/tmp/native-source-fragments-");
    try {
        const { capabilities, documentation: _documents, ...definition } = (await sourceFixture()).release;
        await mkdir(join(root, "owned"));
        await mkdir(join(root, "outside"));
        await writeFile(join(root, "owned/definition.json"), JSON.stringify(definition));
        await writeFile(join(root, "outside/read.json"), JSON.stringify(capabilities[0]));
        await symlink(join(root, "outside"), join(root, "owned/capabilities"));
        await expect(prepareSourceBundle(join(root, "owned"), { get: async () => null })).rejects.toThrow("symbolic");
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
