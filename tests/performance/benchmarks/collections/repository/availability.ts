import { expect, spyOn } from "bun:test";
import {
    FilesystemRegistryReads,
    FilesystemRepositoryCatalogueIndex,
    LocalCollectionRepository,
} from "@bernouy/repository/repository/filesystem";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { availabilityFixture } from "./availabilityFixture";

const fixture = await availabilityFixture();
const results: unknown[] = [];
let metadataReads = 0;
const original = LocalCollectionRepository.prototype.getMetadata;
const observer = spyOn(LocalCollectionRepository.prototype, "getMetadata").mockImplementation(function (
    this: LocalCollectionRepository,
    ...args
) {
    metadataReads++;
    return original.apply(this, args);
});
async function measure(name: string, operation: () => Promise<unknown>) {
    const samples = [];
    for (let i = 0; i < 3; i++) {
        metadataReads = 0;
        let last = performance.now();
        let heartbeatDelayMs = 0;
        const heartbeat = setInterval(() => {
            const now = performance.now();
            heartbeatDelayMs = Math.max(heartbeatDelayMs, now - last - 10);
            last = now;
        }, 10);
        const cpu = process.cpuUsage();
        const started = performance.now();
        try {
            await operation();
            await Bun.sleep(10);
            const used = process.cpuUsage(cpu);
            samples.push({
                durationMs: performance.now() - started - 10,
                metadataReads,
                cpuMs: (used.user + used.system) / 1000,
                heartbeatDelayMs,
            });
        } finally {
            clearInterval(heartbeat);
        }
    }
    const ordered = samples.map((sample) => sample.durationMs).toSorted((a, b) => a - b);
    results.push({ name, samples, p50Ms: ordered[1], p95Ms: ordered[2] });
}
try {
    await measure("cold first historical page (16 releases)", async () => {
        const index = new FilesystemRepositoryCatalogueIndex(fixture.root);
        const page = await new FilesystemRegistryReads(fixture.root, index).catalogue({
            kind: "collection",
            limit: 16,
        });
        expect(page.releases).toHaveLength(16);
        expect(page.nextCursor).toBeString();
    });
    const index = new FilesystemRepositoryCatalogueIndex(fixture.root);
    const reads = new FilesystemRegistryReads(fixture.root, index);
    await reads.catalogue({ kind: "collection", limit: 16 });
    await measure("warm first historical page (16 releases)", () => reads.catalogue({ kind: "collection", limit: 16 }));
    await measure("cold contract catalogue beside collection history", async () => {
        expect(await new FilesystemRepositoryCatalogueIndex(fixture.root).list("contracts")).toEqual([]);
    });
    await measure("publish an independent collection beside 200 releases", async () => {
        const marker = join(fixture.root, "releases/independent/kit/1.0.0.json");
        await Bun.file(marker)
            .exists()
            .then(async (exists) => {
                if (exists) {
                    const { unlink } = await import("node:fs/promises");
                    await unlink(marker);
                }
            });
        expect(await new LocalCollectionRepository(fixture.root).store(fixture.candidate)).toBe(true);
    });
    const report = {
        generatedAt: new Date().toISOString(),
        synthetic: true,
        environment: { bun: Bun.version, platform: process.platform, arch: process.arch, sharedDevelopmentHost: true },
        shape: fixture.shape,
        results,
        maxRssKiB: process.resourceUsage().maxRSS,
    };
    const output = resolve(Bun.argv[2] ?? "artifacts/performance/repository-availability.json");
    await mkdir(resolve(output, ".."), { recursive: true });
    await writeFile(output, JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
} finally {
    observer.mockRestore();
    await fixture.close();
}
