import { expect, test } from "bun:test";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
const script = new URL("../../../../infra/sandbox/firecracker/ownership.py", import.meta.url).pathname;
async function command(args: string[]) {
    const child = Bun.spawn(args, { stdout: "pipe", stderr: "pipe" });
    return {
        code: await child.exited,
        out: await new Response(child.stdout).text(),
        error: await new Response(child.stderr).text(),
    };
}
test("image ownership preserves literal backslashes without allowing command-line injection", async () => {
    const root = await mkdtemp(join(tmpdir(), "image-ownership-"));
    try {
        const tree = join(root, "tree");
        await mkdir(tree);
        await writeFile(join(tree, "system\\x2dslice"), "fixture");
        const archive = await command([
            "python3",
            "-c",
            "import tarfile,sys; p=tarfile.TarInfo(r'system\\x2dslice');p.uid=42;p.gid=43;p.size=0;t=tarfile.open(sys.argv[1],'w');t.addfile(p);t.close()",
            join(root, "source.tar"),
        ]);
        expect(archive.code).toBe(0);
        expect((await command(["python3", script, root])).code).toBe(0);
        const image = join(root, "image.ext4");
        const handle = await import("node:fs/promises").then((fs) => fs.open(image, "wx"));
        await handle.truncate(16 * 1024 ** 2);
        await handle.close();
        expect((await command(["mkfs.ext4", "-q", "-F", "-d", tree, image])).code).toBe(0);
        expect((await command(["debugfs", "-w", "-f", join(root, "ownership.debugfs"), image])).error).not.toContain(
            "Unbalanced",
        );
        const stat = await command(["debugfs", "-R", 'stat "/system\\x2dslice"', image]);
        expect(stat.out).toContain("User:    42");
        expect(stat.out).toContain("Group:    43");
        for (const name of ['bad"quote', "bad\nline", "../escape"]) {
            await command([
                "python3",
                "-c",
                "import tarfile,sys;t=tarfile.open(sys.argv[1],'w');t.addfile(tarfile.TarInfo(sys.argv[2]));t.close()",
                join(root, "source.tar"),
                name,
            ]);
            await rm(join(root, "ownership.debugfs"), { force: true });
            expect((await command(["python3", script, root])).code).not.toBe(0);
            expect(await Bun.file(join(root, "ownership.debugfs")).exists()).toBe(false);
        }
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
