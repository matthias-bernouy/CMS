import { mock } from "bun:test";
import { join } from "node:path";
import { tmpdir } from "node:os";

const fs = { ...(await import("node:fs/promises")) };
const directory = await fs.mkdtemp(join(tmpdir(), "ulvia-expired-write-"));
const paused = Promise.withResolvers<void>();
const resume = Promise.withResolvers<void>();
let pauseNextWrite = false;
mock.module("node:fs/promises", () => ({
    ...fs,
    writeFile: async (...args: Parameters<typeof fs.writeFile>) => {
        if (pauseNextWrite && String(args[0]).startsWith(directory) && String(args[0]).endsWith(".tmp")) {
            pauseNextWrite = false;
            paused.resolve();
            await resume.promise;
        }
        return fs.writeFile(...args);
    },
}));
const { saveConnection, readConnection } = await import("../../../src/config");
const { startBrowserConnection } = await import("../../../src/onboarding");
const abort = new AbortController();
const mode = process.argv[2]!;
const passwordMode = process.argv[3] === "password";
let revocations = 0;
const revoked = Promise.withResolvers<void>();
await saveConnection(directory, "https://previous.test", `pat_${"a".repeat(43)}`);
const session = await startBrowserConnection({
    origin: "https://old.test",
    configDirectory: directory,
    lifetimeMs: mode === "expired" ? 750 : 5000,
    signal: abort.signal,
    fetch: async (url, init) => {
        const path = new URL(String(url)).pathname;
        if (path.endsWith("/login-password")) {
            return Response.json(
                { administrator: true },
                { headers: { "set-cookie": "session=test; Path=/; HttpOnly" } },
            );
        }
        if (path.endsWith("/personal-access-tokens")) {
            const body = JSON.parse(String(init?.body));
            return Response.json({
                token: `pat_${"b".repeat(43)}`,
                metadata: { id: "race-token", expiresAt: body.expiresAt },
            });
        }
        if (path.endsWith("/logout")) {
            return Response.json({ cleared: true });
        }
        if (path.endsWith("/race-token")) {
            revocations++;
            revoked.resolve();
            return Response.json({ revoked: true });
        }
        return Response.json({ items: [], nextCursor: null });
    },
});
try {
    pauseNextWrite = true;
    const url = new URL(session.url);
    const submission = fetch(session.url, {
        method: "POST",
        headers: { origin: url.origin },
        body: new URLSearchParams({
            session: url.pathname.slice(1),
            ...(passwordMode
                ? { mode: "password", email: "admin@site.test", password: "password" }
                : { mode: "token", token: `pat_${"b".repeat(43)}` }),
        }),
    })
        .then((response) => response.text())
        .catch(() => "closed");
    await paused.promise;
    if (mode === "closed") {
        abort.abort();
    }
    const receipt = await session.completion;
    await saveConnection(directory, "https://replacement.test", `pat_${"c".repeat(43)}`);
    resume.resolve();
    await submission;
    if (passwordMode) {
        await revoked.promise;
    }
    const current = await readConnection(directory);
    console.log(
        JSON.stringify({
            connected: receipt.connected,
            revocations,
            reason: receipt.reason,
            origin: current.origin,
            temporaryFiles: (await fs.readdir(directory)).filter((name) => name.endsWith(".tmp")).length,
        }),
    );
} finally {
    resume.resolve();
    session.close();
    mock.restore();
    await fs.rm(directory, { recursive: true, force: true });
}
