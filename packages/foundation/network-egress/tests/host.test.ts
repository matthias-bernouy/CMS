import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect } from "node:net";
import { createPublicProxy } from "../src/exports/index";
test("protected host public addresses stay denied after caller mutates its array", async () => {
    const root = await mkdtemp(join(tmpdir(), "egress-host-"));
    const deniedAddresses = ["1.1.1.1"];
    let dials = 0;
    const proxy = await createPublicProxy(
        {
            socketPath: join(root, "proxy.sock"),
            maximumConnections: 1,
            maximumRequests: null,
            maximumBytes: null,
            connectionSeconds: 1,
            hosts: null,
            deniedAddresses,
            authorize: async () => {},
        },
        {
            resolve: async () => ["1.1.1.1"],
            dial: () => {
                dials++;
                throw new Error("Protected host must never be dialed");
            },
        },
    );
    deniedAddresses.length = 0;
    const client = connect(join(root, "proxy.sock"));
    client.on("error", () => {});
    try {
        const closed = new Promise<void>((resolve) => client.once("close", resolve));
        client.end("CONNECT same-host.example:443 HTTP/1.1\r\n\r\n");
        await closed;
        expect(dials).toBe(0);
    } finally {
        client.destroy();
        await proxy.close();
        await rm(root, { recursive: true, force: true });
    }
});
