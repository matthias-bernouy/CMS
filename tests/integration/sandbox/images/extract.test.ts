import { expect, test } from "bun:test";
import { mkdtemp, rm, stat, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("preparing pinned binaries preserves identical sealed files and refuses mismatches without repair", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-pinned-native-"));
    const run = async (args: string[]) => {
        const p = Bun.spawn(["python3", ...args], { stdout: "pipe", stderr: "pipe" });
        await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
        return p.exited;
    };
    try {
        expect(
            await run([
                "-c",
                `import tarfile,io,sys,pathlib
root=pathlib.Path(sys.argv[1])
with tarfile.open(root/'firecracker-v1.18.0-x86_64.tgz','w:gz') as archive:
 for name in ['firecracker-v1.18.0-x86_64','jailer-v1.18.0-x86_64']:
  data=name.encode();info=tarfile.TarInfo('release/'+name);info.size=len(data);archive.addfile(info,io.BytesIO(data))`,
                root,
            ]),
        ).toBe(0);
        const script = new URL("../../../../infra/sandbox/firecracker/extract.py", import.meta.url).pathname;
        expect(await run([script, root])).toBe(0);
        const file = join(root, "jailer-v1.18.0-x86_64"),
            before = await stat(file);
        expect(before.mode & 0o777).toBe(0o555);
        expect(await run([script, root])).toBe(0);
        expect((await stat(file)).ino).toBe(before.ino);
        await unlink(file);
        await writeFile(file, "foreign");
        expect(await run([script, root])).not.toBe(0);
        expect(await Bun.file(file).text()).toBe("foreign");
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
