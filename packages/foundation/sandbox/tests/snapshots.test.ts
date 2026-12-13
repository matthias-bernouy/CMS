import { expect, test } from "bun:test";
import { readdir, symlink, stat } from "node:fs/promises";
import { join } from "node:path";
import { LocalKekRingProvider } from "@bernouy/envelope-crypto";
import { randomBytes } from "node:crypto";
import { sealSnapshotFile, openSnapshotFile } from "../src/exports/snapshots";
import { fixture, binding } from "./fixture";
test("streamed snapshot round-trip preserves binary bytes and publishes private files", async () => {
    const f = await fixture();
    try {
        const manifest = await sealSnapshotFile(f.options);
        expect(manifest.plaintextBytes).toBe(f.bytes.byteLength);
        expect(Buffer.from(await Bun.file(f.sealed).arrayBuffer()).equals(f.bytes)).toBe(false);
        await openSnapshotFile({ ...f.options, source: f.sealed, destination: f.restored }, manifest);
        expect(Buffer.from(await Bun.file(f.restored).arrayBuffer()).equals(f.bytes)).toBe(true);
        expect((await stat(f.restored)).mode & 0o777).toBe(0o600);
        expect((await readdir(f.root)).some((name) => name.includes(".partial-"))).toBe(false);
    } finally {
        await f.cleanup();
    }
}, 10000);
test("another owner, environment, snapshot generation or image cannot consume the file", async () => {
    const f = await fixture();
    try {
        const manifest = await sealSnapshotFile(f.options);
        for (const changed of [
            { scopeId: "owner-b" },
            { environmentId: "other" },
            { snapshotId: "other" },
            { generation: 2 },
            { imageDigest: `sha256:${"b".repeat(64)}` },
            { kind: "disk" as const },
        ]) {
            await expect(
                openSnapshotFile(
                    { ...f.options, source: f.sealed, destination: f.restored, binding: { ...binding, ...changed } },
                    manifest,
                ),
            ).rejects.toThrow("binding mismatch");
            expect(await Bun.file(f.restored).exists()).toBe(false);
        }
    } finally {
        await f.cleanup();
    }
}, 10000);
test("ciphertext corruption never publishes unauthenticated plaintext and cleans quarantine", async () => {
    const f = await fixture();
    try {
        const manifest = await sealSnapshotFile(f.options);
        const ciphertext = Buffer.from(await Bun.file(f.sealed).arrayBuffer());
        ciphertext[1024] = ciphertext[1024]! ^ 1;
        await Bun.write(f.sealed, ciphertext);
        await expect(
            openSnapshotFile({ ...f.options, source: f.sealed, destination: f.restored }, manifest),
        ).rejects.toThrow();
        expect(await Bun.file(f.restored).exists()).toBe(false);
        expect((await readdir(f.root)).some((name) => name.includes(".partial-"))).toBe(false);
    } finally {
        await f.cleanup();
    }
}, 10000);
test("wrong key, tag, digest and truncated bytes refuse without publishing output", async () => {
    const f = await fixture();
    try {
        const manifest = await sealSnapshotFile(f.options);
        const options = { ...f.options, source: f.sealed, destination: f.restored };
        await expect(
            openSnapshotFile(
                { ...options, keys: new LocalKekRingProvider("test", { test: randomBytes(32) }) },
                manifest,
            ),
        ).rejects.toThrow();
        await expect(
            openSnapshotFile(options, { ...manifest, tag: Buffer.alloc(16).toString("base64") }),
        ).rejects.toThrow();
        await expect(openSnapshotFile(options, { ...manifest, plaintextDigest: "b".repeat(64) })).rejects.toThrow(
            "digest",
        );
        await Bun.write(f.sealed, (await Bun.file(f.sealed).arrayBuffer()).slice(0, 20));
        await expect(openSnapshotFile(options, manifest)).rejects.toThrow("size");
        expect(await Bun.file(f.restored).exists()).toBe(false);
    } finally {
        await f.cleanup();
    }
}, 10000);
test("size, symlink and destination-collision refusals preserve existing bytes", async () => {
    const f = await fixture();
    try {
        await expect(sealSnapshotFile({ ...f.options, maxBytes: 1 })).rejects.toThrow("bounded");
        const link = join(f.root, "link");
        await symlink(f.source, link);
        await expect(sealSnapshotFile({ ...f.options, source: link })).rejects.toThrow();
        await Bun.write(f.sealed, "preserved");
        await expect(sealSnapshotFile(f.options)).rejects.toThrow();
        expect(await Bun.file(f.sealed).text()).toBe("preserved");
        expect((await readdir(f.root)).some((name) => name.includes(".partial-"))).toBe(false);
    } finally {
        await f.cleanup();
    }
}, 10000);
test("already cancelled operations allocate neither keys nor output", async () => {
    const f = await fixture();
    try {
        const controller = new AbortController();
        controller.abort();
        await expect(sealSnapshotFile({ ...f.options, signal: controller.signal })).rejects.toThrow();
        expect(await Bun.file(f.sealed).exists()).toBe(false);
    } finally {
        await f.cleanup();
    }
});
