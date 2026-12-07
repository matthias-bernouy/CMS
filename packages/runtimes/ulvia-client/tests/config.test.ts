import { expect, test } from "bun:test";
import { mkdtemp, lstat, readFile, rm, symlink, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readConnection, saveConnection, forgetConnection } from "../src/config";
import { runClientCli } from "../src/cli";

const token = `pat_${"a".repeat(43)}`;
test("client stores private credentials, refuses symlinks and does not print the token", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-client-test-"));
    const directory = join(root, "config");
    const output: string[] = [];
    const options = {
        configDirectory: directory,
        stdin: async () => token,
        output: (text: string) => output.push(text),
        fetch: async () => Response.json({ items: [], nextCursor: null, catalogueDigest: "sha256:test" }),
    };
    try {
        await runClientCli(["connect", "https://site.test", "--token-stdin"], options);
        expect((await lstat(directory)).mode & 0o077).toBe(0);
        expect((await lstat(join(directory, "connection.json"))).mode & 0o077).toBe(0);
        expect((await readConnection(directory)).token).toBe(token);
        await runClientCli(["status"], options);
        expect(output.join("\n")).not.toContain(token);
        await runClientCli(["disconnect"], options);
        await expect(readConnection(directory)).rejects.toThrow();
        const target = join(root, "target");
        await writeFile(target, "protected");
        await symlink(target, join(directory, "connection.json"));
        await expect(readConnection(directory)).rejects.toThrow();
        expect(await readFile(target, "utf8")).toBe("protected");
        await expect(saveConnection("relative", "https://site.test", token)).rejects.toThrow();
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test("optional malformed cache paths cannot prevent credential removal", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-logout-"));
    const directory = join(root, "config");
    try {
        await saveConnection(directory, "https://site.test", token);
        await mkdir(join(directory, "schemas.json"));
        await forgetConnection(directory);
        await expect(readConnection(directory)).rejects.toThrow();
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test("an elapsed commit deadline preserves the saved profile", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-commit-deadline-"));
    try {
        await saveConnection(root, "https://previous.test", token);
        const before = await readFile(join(root, "connection.json"), "utf8");
        await expect(
            saveConnection(root, "https://replacement.test", token, { expiresAt: Date.now() - 1 }),
        ).rejects.toMatchObject({ name: "TimeoutError" });
        expect(await readFile(join(root, "connection.json"), "utf8")).toBe(before);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
