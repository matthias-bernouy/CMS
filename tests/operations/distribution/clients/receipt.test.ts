import { expect, test } from "bun:test";
import { rename, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { readReceipt, receiptPath } from "../../../../infra/distribution/receipt";
import { publicationFixture } from "../publication/fixture";

test.each(["sdkArchive", "pluginArchive"] as const)("modified %s refuses all remote writes", async (artifact) => {
    const f = await publicationFixture();
    try {
        await writeFile(f[artifact], "changed archive");
        await expect(f.publish()).rejects.toThrow("Invalid or modified");
        expect(f.calls).toEqual([]);
        expect(f.remote.size).toBe(0);
        expect(f.published.size).toBe(0);
    } finally {
        await f.close();
    }
});

test.each(["sdk", "plugins"])("symlinked %s directories cannot substitute external client files", async (name) => {
    const f = await publicationFixture();
    try {
        const path = join(f.destination, name);
        const external = join(f.root, `external-${name}`);
        await rename(path, external);
        await symlink(external, path);
        await expect(f.publish()).rejects.toThrow("real release directories");
        expect(f.calls).toEqual([]);
    } finally {
        await f.close();
    }
});

test("client evidence requires the same exact release version and every archive", async () => {
    const f = await publicationFixture();
    try {
        for (const clients of [
            undefined,
            { ...f.receipt.clients, sdk: { ...f.receipt.clients.sdk, version: "9.0.0" } },
            { ...f.receipt.clients, plugins: [] },
            { ...f.receipt.clients, plugins: [{ ...f.receipt.clients.plugins[0], archive: "../foreign.tar.gz" }] },
        ]) {
            await writeFile(receiptPath(f.destination, f.version), JSON.stringify({ ...f.receipt, clients }));
            await expect(readReceipt(f.destination, f.version)).rejects.toThrow("Invalid or modified");
        }
        expect(f.calls).toEqual([]);
    } finally {
        await f.close();
    }
});

test("a missing SDK blocks catalogue and promotion even when images and CLI exist", async () => {
    const f = await publicationFixture();
    try {
        await f.publish("runtime");
        expect(f.published.has("sdk")).toBe(true);
        f.published.delete("sdk");
        f.calls.length = 0;
        await expect(f.publish("catalogue")).rejects.toThrow("runtime sdk missing");
        expect(f.calls).not.toContain("catalogue");
        expect(f.calls).not.toContain("promotion");
        expect(f.calls).not.toContain("promotion-sdk");
    } finally {
        await f.close();
    }
});

test("changed plugin bytes during catalogue publication prevent both npm promotions", async () => {
    const f = await publicationFixture();
    const original = f.dependencies.repository;
    f.dependencies.repository = async (...args) => {
        const repository = await original(...args);
        return {
            ...repository,
            publish: async (log) => {
                await repository.publish(log);
                await writeFile(f.pluginArchive, "changed after catalogue");
            },
        };
    };
    try {
        await expect(f.publish()).rejects.toThrow("modified build");
        expect(f.calls).toContain("catalogue");
        expect(f.calls).not.toContain("promotion");
        expect(f.calls).not.toContain("promotion-sdk");
    } finally {
        await f.close();
    }
});
