import { test, expect } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, connect } from "node:net";
import { publicIpv4, destination, resolvePublic } from "../src/core/destination";
import { createPublicProxy } from "../src/exports/index";
test("public-only DNS rejects private, metadata, alternate literals and mixed answers", async () => {
    for (const address of [
        "127.0.0.1",
        "10.0.0.1",
        "0.0.0.0",
        "169.254.169.254",
        "168.63.129.16",
        "172.18.0.1",
        "192.168.1.1",
        "100.100.100.200",
        "192.0.2.1",
        "198.18.0.1",
        "203.0.113.1",
        "224.0.0.1",
        "::1",
        "::ffff:8.8.8.8",
    ]) {
        expect(publicIpv4(address)).toBe(false);
    }
    expect(publicIpv4("1.1.1.1")).toBe(true);
    expect(destination("2130706433:443", true, null).hostname).toBe("127.0.0.1");
    await expect(
        resolvePublic(new URL("https://example.test"), {
            resolve: async () => ["1.1.1.1", "127.0.0.1"],
            dial: () => {
                throw new Error("Must not dial");
            },
        }),
    ).rejects.toThrow("non-public");
    for (const url of [
        "user:password@example.test:443",
        "example.test:22",
        "example.test:443/path",
        "example.test:443?secret=x",
    ]) {
        expect(() => destination(url, true, null)).toThrow();
    }
    expect(() => destination("foreign.test:443", true, ["allowed.test"])).toThrow();
});
test("CONNECT pins the validated literal, forwards bounded bytes and closes every socket", async () => {
    const root = await mkdtemp(join(tmpdir(), "browser-proxy-"));
    const target = createServer((socket) => socket.pipe(socket));
    await new Promise<void>((resolve) => target.listen(0, "127.0.0.1", resolve));
    const address = target.address();
    if (!address || typeof address === "string") {
        throw new Error("Fixture port unavailable");
    }
    const dials: unknown[] = [];
    const proxy = await createPublicProxy(
        {
            socketPath: join(root, "proxy.sock"),
            maximumConnections: 2,
            maximumRequests: 8,
            maximumBytes: 512,
            connectionSeconds: 2,
            authorize: async () => {},
            hosts: ["example.test"],
        },
        {
            resolve: async () => ["1.1.1.1"],
            dial: (host, port) => {
                dials.push([host, port]);
                return connect(address.port, "127.0.0.1");
            },
        },
    );
    const socket = connect(join(root, "proxy.sock"));
    socket.on("error", () => {});
    try {
        const handshake = new Promise<string>((resolve) => socket.once("data", (value) => resolve(value.toString())));
        socket.write("CONNECT example.test:443 HTTP/1.1\r\nHost: example.test:443\r\n\r\n");
        expect(await handshake).toContain("200 Connection Established");
        expect(dials).toEqual([["1.1.1.1", 443]]);
        const echo = new Promise<string>((resolve) => socket.once("data", (value) => resolve(value.toString())));
        socket.write("hello");
        expect(await echo).toBe("hello");
        const closed = new Promise<void>((resolve) => socket.once("close", resolve));
        socket.write(Buffer.alloc(1024));
        await closed;
        expect(proxy.usage().bytes).toBeGreaterThan(512);
    } finally {
        socket.destroy();
        await proxy.close();
        await new Promise<void>((resolve) => target.close(() => resolve()));
        await rm(root, { recursive: true, force: true });
    }
});
test("revocation during DNS prevents a dial", async () => {
    const root = await mkdtemp(join(tmpdir(), "browser-proxy-revoked-"));
    let allowed = true,
        dials = 0;
    const proxy = await createPublicProxy(
        {
            socketPath: join(root, "proxy.sock"),
            maximumConnections: 1,
            maximumRequests: 2,
            maximumBytes: 512,
            connectionSeconds: 1,
            hosts: null,
            authorize: async () => {
                if (!allowed) {
                    throw new Error("revoked");
                }
            },
        },
        {
            resolve: async () => {
                allowed = false;
                return ["1.1.1.1"];
            },
            dial: () => {
                dials++;
                throw new Error("Must not dial");
            },
        },
    );
    const socket = connect(join(root, "proxy.sock"));
    socket.on("error", () => {});
    try {
        const closed = new Promise<void>((resolve) => socket.once("close", resolve));
        socket.end("CONNECT example.test:443 HTTP/1.1\r\n\r\n");
        await closed;
        expect(dials).toBe(0);
    } finally {
        socket.destroy();
        await proxy.close();
        await rm(root, { recursive: true, force: true });
    }
});
