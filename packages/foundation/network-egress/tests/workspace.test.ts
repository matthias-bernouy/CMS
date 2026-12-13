import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { connect, createServer } from "node:net";
import { createPublicProxy } from "../src/exports/index";
import { resolvePublic } from "../src/core/destination";
test("explicit null consumption bounds retain per-connection isolation across later requests", async () => {
    const root = await mkdtemp(join(tmpdir(), "workspace-egress-"));
    const echo = createServer((socket) => socket.pipe(socket));
    await new Promise<void>((resolve) => echo.listen(0, "127.0.0.1", resolve));
    const address = echo.address();
    if (!address || typeof address === "string") {
        throw new Error("Missing fixture address");
    }
    let resolutions = 0,
        dials = 0;
    const proxy = await createPublicProxy(
        {
            socketPath: join(root, "proxy.sock"),
            maximumConnections: 2,
            maximumRequests: null,
            maximumBytes: null,
            connectionSeconds: 2,
            hosts: null,
            authorize: async () => {},
        },
        {
            resolve: async () => {
                resolutions++;
                return [resolutions === 6 ? "127.0.0.1" : "1.1.1.1"];
            },
            dial: (host, port) => {
                expect(host).toBe("1.1.1.1");
                expect(port).toBe(443);
                dials++;
                return connect(address.port, "127.0.0.1");
            },
        },
    );
    try {
        for (let index = 0; index < 6; index++) {
            const client = connect(join(root, "proxy.sock"));
            client.on("error", () => {});
            const response = new Promise<string>((resolve) => {
                client.once("data", (value) => resolve(value.toString()));
                client.once("close", () => resolve("closed"));
            });
            client.write("CONNECT reference.example:443 HTTP/1.1\r\n\r\n");
            expect(await response).toContain(index === 5 ? "closed" : "200 Connection Established");
            if (!client.destroyed) {
                const closed = new Promise<void>((resolve) => client.once("close", resolve));
                client.destroy();
                await closed;
            }
        }
        expect(dials).toBe(5);
        expect(resolutions).toBe(6);
    } finally {
        await proxy.close();
        await new Promise<void>((resolve) => echo.close(() => resolve()));
        await rm(root, { recursive: true, force: true });
    }
});
test("IPv6 and mapped or non-public DNS answers remain refused without any dial", async () => {
    for (const address of ["::1", "fc00::1", "fe80::1", "::ffff:127.0.0.1", "169.254.169.254", "10.0.0.1"]) {
        await expect(
            resolvePublic(new URL("https://public-name.example"), {
                resolve: async () => [address],
                dial: () => {
                    throw new Error("Must not dial");
                },
            }),
        ).rejects.toThrow("non-public");
    }
});
