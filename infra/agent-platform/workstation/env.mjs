#!/usr/local/bin/bun
import { mkdir, readFile, lstat, writeFile, symlink } from "node:fs/promises";
import { join } from "node:path";
const directory = "/opt/ulvia/libraries";
const catalogue = JSON.parse(await readFile(join(directory, "catalogue.json"), "utf8"));
const [command, ...args] = process.argv.slice(2);
if (command === "describe" || command === "libraries") {
    process.stdout.write(
        JSON.stringify({
            format: "ulvia-workstation/v1",
            root: "workspace-backed-overlay",
            persistentDirectory: "/workspace",
            network: "public-https-proxy",
            libraries: catalogue.packages,
            installScripts: true,
            browser: { module: "/opt/ulvia/browser.mjs", helper: "launchBrowser", package: "playwright" },
            note: "Use npm, pip and guest sudo apt for additional tools. Only public HTTPS egress is available; local workspace servers remain accessible.",
        }) + "\n",
    );
} else if (command === "add") {
    if (!args.length || args.length > 16 || process.cwd() !== "/workspace") {
        throw new Error("Use ulvia-env add <exact-name@version> from /workspace (at most 16 packages)");
    }
    const selected = args.map((spec) => {
        const found = catalogue.packages.find((p) => `${p.name}@${p.version}` === spec);
        if (!found) {
            throw new Error(`Package is not admitted in this immutable image: ${spec}`);
        }
        return found;
    });
    // Refuse existing project dependency state instead of overwriting authored files.
    for (const name of ["package.json", "node_modules", "ulvia-dependencies.lock.json"]) {
        if (await lstat(join("/workspace", name)).catch(() => null)) {
            throw new Error(`Existing ${name} requires an explicit project edit; no files were replaced`);
        }
    }
    await mkdir("/workspace/node_modules", { mode: 0o700 });
    for (const p of selected) {
        if (p.name.startsWith("@")) {
            await mkdir(join("/workspace/node_modules", p.name.split("/")[0]), { recursive: true });
        }
        await symlink(join(directory, "node_modules", p.name), join("/workspace/node_modules", p.name));
    }
    const dependencies = Object.fromEntries(selected.map((p) => [p.name, p.version]));
    await writeFile(
        "/workspace/package.json",
        JSON.stringify({ private: true, type: "module", dependencies }, null, 2) + "\n",
        { flag: "wx", mode: 0o600 },
    );
    await writeFile(
        "/workspace/ulvia-dependencies.lock.json",
        JSON.stringify({ format: "ulvia-image-dependencies/v1", packages: selected }, null, 2) + "\n",
        { flag: "wx", mode: 0o600 },
    );
    process.stdout.write(JSON.stringify({ added: dependencies, network: false, scripts: false }) + "\n");
} else {
    process.stdout.write(
        "ulvia-env describe | libraries | add <exact-name@version>...\nThe base image is immutable; system changes and /workspace persist privately. Public HTTPS uses the host-filtered proxy.\n",
    );
    if (command && command !== "--help") {
        process.exitCode = 2;
    }
}
