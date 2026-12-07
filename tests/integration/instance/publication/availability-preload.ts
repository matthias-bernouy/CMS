import { createRequire } from "node:module";
import type { FilesystemRepositoryPublicationRegistry as Registry } from "@bernouy/repository/repository/filesystem";
export const availabilityPreload = import.meta.path;

/** Disposable fault scoped to one test namespace; persists counters, never credentials or source bytes. */
if (Bun.main === "/app/packages/runtimes/ulvia-provider-server/src/index.ts") {
    const require = createRequire("/app/packages/runtimes/ulvia-provider-server/package.json");
    const { FilesystemRepositoryPublicationRegistry } = require("@bernouy/repository/repository/filesystem") as {
        FilesystemRepositoryPublicationRegistry: typeof Registry;
    };
    const build = FilesystemRepositoryPublicationRegistry.prototype.buildCollection;
    FilesystemRepositoryPublicationRegistry.prototype.buildCollection = function (envelope, finalize, signal) {
        return build.call(
            this,
            envelope,
            async (publish) => {
                if (JSON.parse(envelope.canonicalJson).collectionId === "delayed.test/sample") {
                    await Bun.sleep(16_100);
                }
                return finalize(publish);
            },
            signal,
        );
    };
    const marker = "/var/lib/cms/files/.availability-test.json";
    const resumed = await Bun.file(marker).exists();
    const counts = resumed
        ? ((await Bun.file(marker).json()) as { builds: number; failedPolls: number })
        : { builds: 0, failedPolls: 0 };
    const original = globalThis.fetch;
    globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        if (!url.pathname.endsWith("/build") && !url.pathname.endsWith("/build-status")) {
            return original(input, init);
        }
        const request = new Request(input, init);
        const body = await request
            .clone()
            .json()
            .catch(() => null);
        if (body?.namespace !== "availability.test") {
            return original(request);
        }
        const response = await original(request);
        if (url.pathname.endsWith("/build")) {
            counts.builds++;
        }
        if (url.pathname.endsWith("/build-status") && !resumed) {
            counts.failedPolls++;
            await response.body?.cancel();
            await Bun.write(marker, JSON.stringify(counts));
            return Response.json(
                { error: { code: "CORE_UNAVAILABLE", output: { message: "Injected status proxy outage" } } },
                { status: 503 },
            );
        }
        await Bun.write(marker, JSON.stringify(counts));
        return response;
    }, original);
}
