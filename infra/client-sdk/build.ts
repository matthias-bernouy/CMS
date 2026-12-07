import { cp, mkdir, readFile, readdir, writeFile, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { versionArgument } from "../distribution/options";

const version = versionArgument(Bun.argv.slice(2), "Usage: bun run infra/client-sdk/build.ts --version <version>");
const root = resolve(import.meta.dir, "../..");
const output = join(root, "artifacts/client-sdk/package");
const types = Bun.spawn(["bun", "x", "tsc", "--build", "packages/runtimes/ulvia-client"], {
    cwd: root,
    stdout: "inherit",
    stderr: "inherit",
});
if ((await types.exited) !== 0) {
    throw new Error("Client declarations failed");
}
await rm(output, { recursive: true, force: true });
await mkdir(join(output, "dist"), { recursive: true });
for (const [entry, outfile] of [
    ["packages/platform/client/src/exports/index.ts", "index.js"],
    ["packages/runtimes/ulvia-client/src/index.ts", "cli.js"],
    ["packages/runtimes/ulvia-client/src/node.ts", "node.js"],
] as const) {
    const result = await Bun.build({
        entrypoints: [join(root, entry)],
        target: "node",
        plugins: [
            {
                name: "jsonc-esm",
                setup(build) {
                    if (outfile === "node.js") {
                        build.onResolve({ filter: /^@bernouy\/ulvia-client$/u }, () => ({
                            path: "@cyaxis/ulvia-sdk",
                            external: true,
                        }));
                    }
                    build.onResolve({ filter: /^jsonc-parser$/u }, () => ({
                        path: Bun.resolveSync("jsonc-parser", join(root, "packages/platform/contracts")).replace(
                            "/umd/",
                            "/esm/",
                        ),
                    }));
                },
            },
        ],
        format: "esm",
        minify: false,
        sourcemap: "external",
        outdir: join(output, "dist"),
        naming: outfile,
    });
    if (!result.success) {
        throw new AggregateError(result.logs, "Client package build failed");
    }
}
const declarations = join(root, "packages/platform/client/dist");
async function copyDeclarations(directory: string, prefix = "") {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
        const relative = join(prefix, entry.name);
        if (entry.isDirectory()) {
            await copyDeclarations(join(directory, entry.name), relative);
        } else if (entry.name.endsWith(".d.ts")) {
            const destination = join(output, "types", relative);
            await mkdir(dirname(destination), { recursive: true });
            const text = (await readFile(join(directory, entry.name), "utf8")).replace(
                /(from ")[.][.]?\/[^"]+(")/gu,
                (value) => value.slice(0, -1) + '.js"',
            );
            await writeFile(destination, text);
        }
    }
}
await copyDeclarations(declarations);
await writeFile(
    join(output, "types/node.d.ts"),
    (await readFile(join(root, "packages/runtimes/ulvia-client/dist/node.d.ts"), "utf8")).replaceAll(
        '"@bernouy/ulvia-client"',
        '"@cyaxis/ulvia-sdk"',
    ),
);
for (const name of ["README.md", "SKILL.md"]) {
    await cp(join(root, "packages/platform/client", name), join(output, name));
}
await cp(join(root, "LICENSE"), join(output, "LICENSE"));
await writeFile(
    join(output, "package.json"),
    JSON.stringify(
        {
            name: "@cyaxis/ulvia-sdk",
            version,
            type: "module",
            license: "MIT",
            description: "Discover and invoke Ulvia HTTP capabilities with a personal access token.",
            main: "./dist/index.js",
            types: "./types/exports/index.d.ts",
            exports: {
                ".": { types: "./types/exports/index.d.ts", default: "./dist/index.js" },
                "./node": { types: "./types/node.d.ts", default: "./dist/node.js" },
            },
            bin: { "ulvia-client": "./dist/cli.js" },
            files: ["dist", "types", "README.md", "SKILL.md", "LICENSE", "plugins"],
            publishConfig: { access: "public", registry: "https://registry.npmjs.org/" },
            engines: { node: ">=22" },
        },
        null,
        2,
    ) + "\n",
);
console.log(output);
