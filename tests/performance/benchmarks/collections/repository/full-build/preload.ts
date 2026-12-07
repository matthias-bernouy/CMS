import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import type {
    FilesystemRepositoryPublicationRegistry as Registry,
    LocalCollectionRepository as Collections,
    LocalContractReleases as Contracts,
} from "@bernouy/repository/repository/filesystem";

type Counter = { calls: number; durationMs: number; bytes: number };
type Sample = {
    startedAt: string;
    version: string;
    durationMs: number;
    beforeFinalizationMs: number;
    namespaceWaitMs: number;
    finalizationMs: number;
    success: boolean;
    cpuMs: number;
    peakRssBytes: number;
    maxEventLoopDelayMs: number;
    phases: Record<string, Counter>;
};
let active: Sample | undefined;
const reports: Sample[] = [];
async function measured<T>(name: string, operation: () => Promise<T>, bytes?: (value: T) => number) {
    const sample = active;
    const started = performance.now();
    try {
        const value = await operation();
        if (sample && bytes) {
            sample.phases[name]!.bytes += bytes(value);
        }
        return value;
    } finally {
        if (sample) {
            sample.phases[name]!.calls++;
            sample.phases[name]!.durationMs += performance.now() - started;
        }
    }
}
if (Bun.main === "/app/packages/runtimes/ulvia-provider-server/src/index.ts") {
    const require = createRequire("/app/packages/runtimes/ulvia-provider-server/package.json");
    const api = require("@bernouy/repository/repository/filesystem") as {
        FilesystemRepositoryPublicationRegistry: typeof Registry;
        LocalCollectionRepository: typeof Collections;
        LocalContractReleases: typeof Contracts;
    };
    const metadata = api.LocalCollectionRepository.prototype.getMetadata;
    api.LocalCollectionRepository.prototype.getMetadata = function (...args) {
        return measured(
            "metadata",
            () => metadata.apply(this, args),
            (value) => (value ? Buffer.byteLength(value.canonicalJson) : 0),
        );
    };
    const store = api.LocalCollectionRepository.prototype.store;
    api.LocalCollectionRepository.prototype.store = function (...args) {
        return measured("historyAndStorage", () => store.apply(this, args));
    };
    const catalogue = api.LocalContractReleases.prototype.catalogue;
    api.LocalContractReleases.prototype.catalogue = function (...args) {
        return measured("contractCatalogue", () => catalogue.apply(this, args));
    };
    const compile = Bun.build;
    Bun.build = function (...args) {
        return measured("typescriptBundling", () => compile.apply(Bun, args));
    };
    const build = api.FilesystemRepositoryPublicationRegistry.prototype.buildCollection;
    api.FilesystemRepositoryPublicationRegistry.prototype.buildCollection = async function (
        envelope,
        finalize,
        signal,
    ) {
        const release = JSON.parse(envelope.canonicalJson) as { collectionId: string; version: string };
        if (release.collectionId !== "cyaxis-agency/general-blocs") {
            return build.call(this, envelope, finalize, signal);
        }
        if (active) {
            throw new Error("Full-build diagnostic requires serial publication");
        }
        const sample: Sample = {
            startedAt: new Date().toISOString(),
            version: release.version,
            durationMs: 0,
            beforeFinalizationMs: 0,
            namespaceWaitMs: 0,
            finalizationMs: 0,
            success: false,
            cpuMs: 0,
            peakRssBytes: process.memoryUsage().rss,
            maxEventLoopDelayMs: 0,
            phases: Object.fromEntries(
                ["metadata", "historyAndStorage", "contractCatalogue", "typescriptBundling"].map((name) => [
                    name,
                    { calls: 0, durationMs: 0, bytes: 0 },
                ]),
            ),
        };
        active = sample;
        const started = performance.now();
        const cpu = process.cpuUsage();
        let heartbeat = started;
        const timer = setInterval(() => {
            const now = performance.now();
            sample.maxEventLoopDelayMs = Math.max(sample.maxEventLoopDelayMs, now - heartbeat - 25);
            heartbeat = now;
            sample.peakRssBytes = Math.max(sample.peakRssBytes, process.memoryUsage().rss);
        }, 25);
        try {
            const result = await build.call(
                this,
                envelope,
                async (publish) => {
                    sample.beforeFinalizationMs = performance.now() - started;
                    const waiting = performance.now();
                    return finalize(async () => {
                        sample.namespaceWaitMs = performance.now() - waiting;
                        const finalizing = performance.now();
                        try {
                            return await publish();
                        } finally {
                            sample.finalizationMs = performance.now() - finalizing;
                        }
                    });
                },
                signal,
            );
            sample.success = true;
            return result;
        } finally {
            clearInterval(timer);
            const used = process.cpuUsage(cpu);
            sample.cpuMs = (used.user + used.system) / 1000;
            sample.durationMs = performance.now() - started;
            sample.peakRssBytes = Math.max(sample.peakRssBytes, process.memoryUsage().rss);
            active = undefined;
            reports.push(sample);
            writeFileSync("/var/lib/cms/files/.full-build-report.json", JSON.stringify(reports), { mode: 0o600 });
        }
    };
}
