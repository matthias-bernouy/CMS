import { expect, test } from "bun:test";
import { mkdtemp, rm, chmod } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { initializeWorkerKeys } from "../src/operator/keys";
import { workerKeys } from "../src/keys";
test("worker keys initialize once, survive restart/rotation and fail closed on missing unwrap material", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-worker-keys-")),
        file = join(root, "keys.json");
    try {
        await initializeWorkerKeys(file);
        const before = await Bun.file(file).text();
        await expect(initializeWorkerKeys(file)).rejects.toThrow();
        expect(await Bun.file(file).text()).toBe(before);
        const first = await workerKeys(file, "worker-a");
        const ciphertext = await first.field.encrypt("retained private record");
        const oldSnapshotKey = await first.keys.generateDek();
        const config = JSON.parse(before);
        config.activeKeyId = "second";
        config.keys.second = randomBytes(32).toString("base64");
        await Bun.write(file, JSON.stringify(config));
        const reopened = await workerKeys(file, "worker-a");
        expect(await reopened.field.decrypt(ciphertext)).toBe("retained private record");
        expect(await reopened.keys.unwrap(oldSnapshotKey.wrapped, oldSnapshotKey.keyId)).toEqual(
            oldSnapshotKey.plaintext,
        );
        delete config.keys.primary;
        await Bun.write(file, JSON.stringify(config));
        await expect(workerKeys(file, "worker-a")).rejects.toThrow();
        first.clear();
        reopened.clear();
        oldSnapshotKey.plaintext.fill(0);
        await chmod(file, 0o644);
        await expect(workerKeys(file, "worker-a")).rejects.toThrow("private");
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
