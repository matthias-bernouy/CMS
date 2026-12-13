import { expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile, rm, symlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { runtimeBuildInputDigest } from "../../infra/runtime-identity";

test("runtime build identity includes code, dependency lock, image recipe and shipped metadata while excluding generated output", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-code-identity-"));
    const write = async (path: string, value: string) => {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), value);
    };
    try {
        for (const path of [
            "bun.lock",
            "package.json",
            "tsconfig.base.json",
            "infra/images/provider/Dockerfile",
            "packages/example/package.json",
            "packages/example/src/index.ts",
        ]) {
            await write(path, path);
        }
        const metadata = new TextEncoder().encode("shipped-native-inventory");
        const baseline = await runtimeBuildInputDigest(root, metadata);
        await write("packages/example/dist/generated/runtime.json", "generated output");
        await write("packages/example/tests/fixture.ts", "test input");
        expect(await runtimeBuildInputDigest(root, metadata)).toBe(baseline);
        for (const path of ["bun.lock", "infra/images/provider/Dockerfile", "packages/example/src/index.ts"]) {
            await write(path, "changed");
            expect(await runtimeBuildInputDigest(root, metadata)).not.toBe(baseline);
            await write(path, path);
        }
        expect(await runtimeBuildInputDigest(root, new Uint8Array([1, 2, 3]))).not.toBe(baseline);
        await symlink(join(root, "bun.lock"), join(root, "packages/example/src/linked.ts"));
        await expect(runtimeBuildInputDigest(root, metadata)).rejects.toThrow("Symbolic runtime build input");
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
