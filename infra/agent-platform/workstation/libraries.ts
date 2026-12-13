import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { cp, mkdir, realpath, symlink, lstat } from "node:fs/promises";
import { join, dirname, relative } from "node:path";
const roots = {
    playwright: "1.65.1",
    zod: "4.6.7",
    yaml: "2.9.1",
    linkedom: "0.18.15",
    typescript: "7.0.2",
    "@biomejs/biome": "2.6.4",
};
/** Copy only already locked dependencies. No registry, install hooks or workspace package is executed. */
export async function prepareLibraries(repository: string, destination: string) {
    const packages = new Map<string, { name: string; version: string; directory: string }>();
    const rootModules = join(destination, "node_modules");
    await mkdir(rootModules, { recursive: true });
    const locate = async (name: string, from: string) => {
        const require = createRequire(join(from, "package.json"));
        let target: string;
        try {
            target = require.resolve(`${name}/package.json`);
        } catch {
            target = require.resolve(name);
        }
        let directory = dirname(target);
        for (let depth = 0; depth < 16; depth++) {
            const file = Bun.file(join(directory, "package.json"));
            if (await file.exists()) {
                const info = await file.json();
                if (info.name === name) {
                    return { directory: await realpath(directory), info };
                }
            }
            directory = dirname(directory);
        }
        throw new Error(`Cannot locate locked library ${name}`);
    };
    const copy = async (name: string, from: string): Promise<{ name: string; version: string; directory: string }> => {
        const { directory, info } = await locate(name, from);
        if (
            !directory.startsWith(join(repository, "node_modules/.bun/")) ||
            !/^[0-9]+\.[0-9]+\.[0-9]+/u.test(info.version)
        ) {
            throw new Error("Only third-party frozen workspace dependencies can enter this image");
        }
        const key = `${name}@${info.version}`,
            previous = packages.get(key);
        if (previous) {
            return previous;
        }
        if (packages.size >= 128) {
            throw new Error("Image library closure exceeds its bound");
        }
        const target = join(rootModules, ".store", createHash("sha256").update(key).digest("hex"), "package");
        const record = { name, version: info.version, directory: target };
        packages.set(key, record);
        await cp(directory, target, {
            recursive: true,
            dereference: true,
            filter: async (source) => {
                if ((await lstat(source)).isSymbolicLink() && !(await realpath(source)).startsWith(directory + "/")) {
                    throw new Error("External symlink in locked library");
                }
                return true;
            },
        });
        for (const dependency of Object.keys({ ...info.dependencies, ...info.optionalDependencies })) {
            let child;
            try {
                child = await copy(dependency, directory);
            } catch (error) {
                if (
                    Object.hasOwn(info.optionalDependencies ?? {}, dependency) &&
                    String(error).includes("Cannot find module")
                ) {
                    continue;
                }
                throw error;
            }
            const link = join(target, "node_modules", dependency);
            await mkdir(dirname(link), { recursive: true });
            await symlink(relative(dirname(link), child.directory), link);
        }
        return record;
    };
    const glob = new Bun.Glob("*/node_modules/*/package.json");
    const scopes = new Bun.Glob("*/node_modules/@*/*/package.json");
    const manifests = [
        ...glob.scanSync({ cwd: join(repository, "node_modules/.bun"), absolute: true }),
        ...scopes.scanSync({ cwd: join(repository, "node_modules/.bun"), absolute: true }),
    ];
    const selected = [];
    for (const [name, version] of Object.entries(roots)) {
        const candidates = manifests.filter((file) => file.endsWith(`/node_modules/${name}/package.json`));
        let found: string | undefined;
        for (const candidate of candidates) {
            if ((await Bun.file(candidate).json()).version === version) {
                found = candidate;
                break;
            }
        }
        if (!found) {
            throw new Error(`Missing frozen library ${name}`);
        }
        const record = await copy(name, dirname(found)),
            link = join(rootModules, name);
        await mkdir(dirname(link), { recursive: true });
        await symlink(relative(dirname(link), record.directory), link);
        selected.push({ name, version: record.version });
    }
    const inventory = {
        format: "ulvia-image-library-catalogue/v1",
        packages: selected,
        closure: [...packages.values()].map(({ name, version }) => ({ name, version })),
    };
    await Bun.write(join(destination, "catalogue.json"), JSON.stringify(inventory, null, 2) + "\n");
    return inventory;
}
