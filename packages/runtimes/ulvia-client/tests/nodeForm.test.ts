import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { connectForm } from "../src/node";
import { saveConnection, readConnection } from "../src/config";
import { previous, token, catalogue } from "./onboarding/fixture";

test("the public SDK form opens once, returns only metadata and isolates a new site from the default profile", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-node-form-"));
    const old = process.env.ULVIA_CLIENT_CONFIG_DIR;
    process.env.ULVIA_CLIENT_CONFIG_DIR = root;
    let opened = "";
    try {
        await saveConnection(root, "https://previous.test", previous);
        const before = await readFile(join(root, "connection.json"), "utf8");
        const form = await connectForm({
            origin: "https://site.test",
            fetch: catalogue,
            openBrowser: async (url) => {
                opened = url;
                return false;
            },
        });
        try {
            expect(form.connectionUrl).toBe(opened);
            expect(form.browserOpened).toBe(false);
            expect(form.configDirectory).toBe(join(root, "sites", encodeURIComponent("https://site.test")));
            const local = new URL(form.connectionUrl);
            const response = await fetch(form.connectionUrl, {
                method: "POST",
                headers: { origin: local.origin },
                body: new URLSearchParams({ mode: "token", session: local.pathname.slice(1), token }),
            });
            expect(response.status).toBe(200);
            await response.text();
            expect(await form.completion).toEqual({ connected: true, origin: "https://site.test" });
            expect((await readConnection(form.configDirectory)).token).toBe(token);
            expect(await readFile(join(root, "connection.json"), "utf8")).toBe(before);
            expect(JSON.stringify(form)).not.toContain(token);
            expect(JSON.stringify(await form.completion)).not.toContain(token);
        } finally {
            form.close();
        }
    } finally {
        if (old === undefined) {
            delete process.env.ULVIA_CLIENT_CONFIG_DIR;
        } else {
            process.env.ULVIA_CLIENT_CONFIG_DIR = old;
        }
        await rm(root, { recursive: true, force: true });
    }
});

test("a failed browser launcher closes the SDK form instead of leaving a listener", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-node-launch-"));
    let url = "";
    try {
        await expect(
            connectForm({
                origin: "https://site.test",
                configDirectory: root,
                openBrowser: async (value) => {
                    url = value;
                    throw Error("Browser unavailable");
                },
            }),
        ).rejects.toThrow("Browser unavailable");
        await expect(fetch(url)).rejects.toThrow();
        await expect(readConnection(root)).rejects.toThrow();
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
