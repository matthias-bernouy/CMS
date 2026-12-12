import { expect, test } from "bun:test";
import { createServer } from "node:http";
import { observeNativeMaintenance } from "./observer";

async function maintenanceServer(resetFirstAsset: boolean, assetStatus = 200) {
    let assets = 0;
    const path = `/_content/maintenance/${"a".repeat(64)}/0`;
    const server = createServer((request, response) => {
        if (request.url === path) {
            assets++;
            if (resetFirstAsset && assets === 1) {
                request.socket.destroy();
                return;
            }
            response.writeHead(assetStatus, { "ulvia-maintenance": "upgrade" });
            response.end("body{}");
            return;
        }
        response.writeHead(503, { "content-type": "text/html", "ulvia-maintenance": "upgrade" });
        response.end(`<html><head><link href="${path}" rel="stylesheet"></head><body>Smoke Page</body></html>`);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") {
        throw new Error("Maintenance fixture needs a local TCP address");
    }
    return {
        origin: `http://127.0.0.1:${address.port}`,
        async reached(count: number) {
            const deadline = Date.now() + 3000;
            while (assets < count && Date.now() < deadline) {
                await Bun.sleep(10);
            }
            expect(assets).toBeGreaterThanOrEqual(count);
        },
        async close() {
            await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
        },
    };
}

test("maintenance observation tolerates a real asset TCP handoff and still requires a complete valid response", async () => {
    const server = await maintenanceServer(true);
    const stop = observeNativeMaintenance(server);
    try {
        await server.reached(2);
        await stop();
    } finally {
        await stop().catch(() => undefined);
        await server.close();
    }
});

test("maintenance observation retains asset HTTP assertion failures", async () => {
    const server = await maintenanceServer(false, 404);
    const stop = observeNativeMaintenance(server);
    try {
        await server.reached(1);
        await expect(stop()).rejects.toThrow();
    } finally {
        await stop().catch(() => undefined);
        await server.close();
    }
});
