import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";

// Run with Node against the installed package, never workspace source imports.
const directory = resolve(process.argv[2] ?? "artifacts/client-sdk/consumer/node_modules/@cyaxis/ulvia-sdk");
const sdk = await import(pathToFileURL(join(directory, "dist/index.js")).href);
const { connect, connectForm } = await import(pathToFileURL(join(directory, "dist/node.js")).href);
const config = await mkdtemp(join(tmpdir(), "ulvia-consumer-"));
let requests = 0;
const server = createServer((_request, response) => {
    requests++;
    response.writeHead(403, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: { code: "ACCESS_DENIED", retryable: false } }));
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const saved = { schema: "ulvia.http-client.v1", origin, token: "pat_" + "a".repeat(43), generation: randomUUID() };
    const path = join(config, "connection.json");
    await writeFile(path, JSON.stringify(saved), { mode: 0o600 });
    const client = await connect({ configDirectory: config });
    assert(client instanceof sdk.UlviaClient, "Node adapter must share the public SDK class");
    await assert.rejects(
        client.contracts(),
        (error) => error instanceof sdk.UlviaClientError && error.status === 403 && error.code === "ACCESS_DENIED",
    );
    await writeFile(path, JSON.stringify({ ...saved, generation: randomUUID() }), { mode: 0o600 });
    await assert.rejects(client.contracts(), /saved connection changed/u);
    const fresh = await connect({ configDirectory: config });
    await rm(path);
    await assert.rejects(fresh.contracts());
    const form = await connectForm({ origin, configDirectory: config, openBrowser: async () => false });
    assert.equal(form.browserOpened, false);
    form.close();
    assert.deepEqual(await form.completion, { connected: false, origin, reason: "closed" });
    assert.equal(requests, 1, "replacement and logout must refuse before network I/O");
    console.log(
        JSON.stringify({
            sharedClientIdentity: true,
            sharedErrorIdentity: true,
            connectionReplacementRefused: true,
            logoutRefused: true,
            requests,
        }),
    );
} finally {
    await rm(config, { recursive: true, force: true });
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
}
