import { expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

test("the standalone official Source loader starts from shipped metadata without authored assets, schema compilation or synthetic publication hashes", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-native-sources-"));
    try {
        const entry = join(root, "entry.ts");
        const module = resolve(import.meta.dir, "../../../src/exports/sources.ts");
        await writeFile(
            entry,
            `import { loadOfficialSourceInventory } from ${JSON.stringify(module)};
const digest = crypto.subtle.digest.bind(crypto.subtle);
let hashes = 0;
crypto.subtle.digest = (...args) => { hashes++; return digest(...args); };
const inventory = await loadOfficialSourceInventory();
console.log(JSON.stringify({ hashes, descriptions: inventory.sources.length,
    ids: inventory.implementations.map(({source}) => source.release.sourceId).sort() }));
`,
        );
        const destination = join(root, "empty-runtime");
        await mkdir(destination);
        const outfile = join(destination, "index.mjs");
        const bundle = await Bun.build({ entrypoints: [entry], target: "bun", format: "esm", metafile: true });
        expect(bundle.success, JSON.stringify(bundle.logs)).toBe(true);
        await Bun.write(outfile, bundle.outputs[0]!);
        const inputs = Object.keys(bundle.metafile!.inputs);
        for (const suffix of [
            "sdk/src/schema/compile.ts",
            "sdk/src/schema/visit.ts",
            "sdk/src/schema/checks.ts",
            "sdk/src/compiler/contracts/sources.ts",
            "sdk/src/compiler/contracts/documentDirectory.ts",
            "sdk/src/compiler/implementations/index.ts",
        ]) {
            expect(inputs.some((path) => path.endsWith(suffix))).toBe(false);
        }
        await expect(stat(join(destination, "docs"))).rejects.toMatchObject({ code: "ENOENT" });
        const child = Bun.spawn([process.execPath, "--no-macros", outfile], {
            cwd: destination,
            stdout: "pipe",
            stderr: "pipe",
        });
        const [code, stdout, stderr] = await Promise.all([
            child.exited,
            new Response(child.stdout).text(),
            new Response(child.stderr).text(),
        ]);
        expect(stderr).toBe("");
        expect(code).toBe(0);
        const result = JSON.parse(stdout);
        expect(result).toMatchObject({ hashes: 21, descriptions: 21 });
        expect(result.ids).toHaveLength(19);
        expect(result.ids).toContain("ulvia/cms.content");
        expect(result.ids).not.toContain("ulvia/provider.cms-instances");
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
