import { expect, test } from "bun:test";
import { readConnection } from "../../src/config";
import { fixture } from "./fixture";
import { runClientCli } from "../../src/cli";
import { token } from "./fixture";

test("attempt limits and expiry close listeners without saving credentials", async () => {
    const f = await fixture();
    try {
        for (let attempt = 0; attempt < 5; attempt += 1) {
            const response = await f.submit({ token: "invalid" });
            expect(response.status).toBe(400);
            await response.text();
        }
        expect(await f.completion).toMatchObject({ connected: false, reason: "attempt_limit" });
        await expect(readConnection(f.directory)).rejects.toThrow();
        await expect(fetch(f.url)).rejects.toThrow();
    } finally {
        await f.cleanup();
    }
    const expired = await fixture({ lifetimeMs: 20 });
    try {
        expect(await expired.completion).toMatchObject({ connected: false, reason: "expired" });
        await expect(fetch(expired.url)).rejects.toThrow();
        await expect(readConnection(expired.directory)).rejects.toThrow();
    } finally {
        await expired.cleanup();
    }
});

test("only one validation runs at a time and expiry aborts in-flight validation without writing credentials", async () => {
    let calls = 0;
    const started = Promise.withResolvers<void>();
    const f = await fixture({
        lifetimeMs: 300,
        fetch: async (_url, init) => {
            calls += 1;
            started.resolve();
            return new Promise((_resolve, reject) => {
                init!.signal!.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
            });
        },
    });
    try {
        const pending = f
            .submit()
            .then((response) => response.text())
            .catch(() => "closed");
        await started.promise;
        expect((await f.submit()).status).toBe(409);
        expect(await f.completion).toMatchObject({ connected: false, reason: "expired" });
        await pending;
        expect(calls).toBe(1);
        await expect(readConnection(f.directory)).rejects.toThrow();
    } finally {
        await f.cleanup();
    }
});

test("CLI opens the browser itself and returns only a local link and a successful connection receipt", async () => {
    const f = await fixture();
    const output: string[] = [];
    try {
        await runClientCli(["connect", "https://site.test", "--browser"], {
            configDirectory: f.directory,
            stdin: async () => {
                throw new Error("Interactive setup must not read stdin");
            },
            output: (text) => output.push(text),
            fetch: async () => Response.json({ items: [], nextCursor: null }),
            openBrowser: async (url) => {
                const local = new URL(url);
                const response = await fetch(url, {
                    method: "POST",
                    headers: { origin: local.origin },
                    body: new URLSearchParams({ session: local.pathname.slice(1), mode: "token", token }),
                });
                await response.text();
                return true;
            },
        });
        expect(output).toHaveLength(2);
        expect(JSON.parse(output[0]!)).toHaveProperty("connectionUrl");
        expect(JSON.parse(output[1]!)).toEqual({ connected: true, origin: "https://site.test" });
        expect(output.join("")).not.toContain(token);
    } finally {
        await f.cleanup();
    }
});

test("a slow catalogue is aborted before the form socket deadline and cannot save credentials", async () => {
    let aborted = false;
    const f = await fixture({
        fetch: async (_input, init) =>
            new Promise((_resolve, reject) => {
                init!.signal!.addEventListener(
                    "abort",
                    () => {
                        aborted = true;
                        reject(new Error("timeout"));
                    },
                    { once: true },
                );
            }),
    });
    try {
        const response = await f.submit();
        expect(response.status).toBe(400);
        expect(await response.text()).toContain("The connection could not be saved");
        expect(aborted).toBe(true);
        await expect(readConnection(f.directory)).rejects.toThrow();
    } finally {
        await f.cleanup();
    }
}, 15_000);
