import type { ProviderManifest } from "@bernouy/ulvia-sources/execution";
import { expect, test } from "bun:test";
import { gatewayRoute } from "../../../../../tests/integration/gateway/fixtures";
import { RefreshingProviderRoutes } from "../../src/runtime/gateway/providers/RefreshingProviderRoutes";

async function fixture() {
    let now = Date.now();
    const route = structuredClone(await gatewayRoute());
    route.installation.observation!.observedAt = new Date(now - 61_000).toISOString();
    let lookups = 0;
    let probes = 0,
        failures = 0;
    let sourceProof: ProviderManifest["source"];
    let read = async () => route.installation.observation!.report;
    const routes = new RefreshingProviderRoutes(
        {
            resolve: async () => {
                lookups++;
                return structuredClone(route);
            },
            isCurrent: async () => true,
        },
        {
            installations: {
                recordObservation: async (_scope, revision, report) => {
                    if (route.installation.revision !== revision) {
                        throw new Error("revision changed");
                    }
                    route.installation.observation = {
                        observedAt: new Date(now).toISOString(),
                        report: report as never,
                    };
                    route.installation.revision++;
                    return route.installation;
                },
            } as never,
            resolveSecret: async () => "stored-report-credential",
            readReport: async (_endpoint, _token, source) => {
                sourceProof = source;
                probes++;
                return read();
            },
            reportFailure: () => {
                failures++;
            },
            now: () => now,
        },
    );
    return {
        routes,
        route,
        fail: () => {
            read = async () => {
                throw new Error("offline");
            };
        },
        setRead: (value: typeof read) => {
            read = value;
        },
        tick: () => {
            now += 61_000;
        },
        lookups: () => lookups,
        probes: () => probes,
        sourceProof: () => sourceProof,
        failures: () => failures,
    };
}

test("remote selected Providers renew their own observation with one coalesced probe", async () => {
    const f = await fixture();
    const routes = await Promise.all(Array.from({ length: 8 }, () => f.routes.resolve("site-a", "ulvia/catalog")));
    expect(f.probes()).toBe(1);
    expect(routes.every((route) => route!.installation.revision === 3)).toBe(true);
    await f.routes.resolve("site-a", "ulvia/catalog");
    expect(f.probes()).toBe(1);
    f.tick();
    await f.routes.resolve("site-a", "ulvia/catalog");
    expect(f.probes()).toBe(2);
});

test("failed remote probes back off, and disablement during a probe cannot be overwritten", async () => {
    const f = await fixture();
    f.fail();
    await f.routes.resolve("site-a", "ulvia/catalog");
    await f.routes.resolve("site-a", "ulvia/catalog");
    expect(f.probes()).toBe(1);
    expect(f.failures()).toBe(1);
    f.tick();
    f.setRead(async () => {
        f.route.installation.installation.status = "disabled";
        f.route.installation.revision++;
        return f.route.installation.observation!.report;
    });
    expect((await f.routes.resolve("site-a", "ulvia/catalog"))!.installation.installation.status).toBe("disabled");
    expect(f.failures()).toBe(2);
});

test("official warm-up and calls to other contracts share one installation renewal", async () => {
    const f = await fixture();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    f.setRead(async () => {
        await gate;
        return f.route.installation.observation!.report;
    });
    const warming = f.routes.warm("site-a", "ulvia/cms.installations");
    const invoking = Promise.all(Array.from({ length: 8 }, () => f.routes.resolve("site-a", "ulvia/catalog")));
    await Bun.sleep(0);
    expect(f.probes()).toBe(1);
    release();
    const [official, calls] = await Promise.all([warming, invoking]);
    expect(official).toBeUndefined();
    expect(calls.every((route) => route!.installation.revision === 3)).toBe(true);
    expect(f.failures()).toBe(0);
});

test("disabled installations are never probed during official warm-up", async () => {
    const f = await fixture();
    f.route.installation.installation.status = "disabled";
    await f.routes.resolve("site-a", "ulvia/cms.installations");
    expect(f.probes()).toBe(0);
    expect(f.failures()).toBe(0);
});

test("bursts of official warm-up coalesce route reads without caching live authorization", async () => {
    const f = await fixture();
    await Promise.all(Array.from({ length: 96 }, () => f.routes.warm("site-a", "ulvia/cms.installations")));
    const warmedReads = f.lookups();
    expect(warmedReads).toBe(2);
    expect(f.probes()).toBe(1);
    await Promise.all(Array.from({ length: 96 }, () => f.routes.warm("site-a", "ulvia/cms.installations")));
    expect(f.lookups()).toBe(warmedReads);
    f.route.installation.installation.status = "disabled";
    expect((await f.routes.resolve("site-a", "ulvia/catalog"))!.installation.installation.status).toBe("disabled");
    expect(f.lookups()).toBe(warmedReads + 1);
});

test("cold invocation bursts share route resolution and reread state after completion", async () => {
    const f = await fixture();
    await Promise.all(Array.from({ length: 96 }, () => f.routes.resolve("site-a", "ulvia/catalog")));
    expect(f.lookups()).toBe(2);
    expect(f.probes()).toBe(1);
    f.route.installation.installation.status = "disabled";
    const burst = await Promise.all(Array.from({ length: 96 }, () => f.routes.resolve("site-a", "ulvia/catalog")));
    expect(burst.every((route) => route!.installation.installation.status === "disabled")).toBeTrue();
    expect(f.lookups()).toBe(3);
});

test("valid observations refresh in the background; hard expiry still waits", async () => {
    const f = await fixture();
    f.route.installation.observation!.observedAt = new Date(Date.now() - 31_000).toISOString();
    let release!: () => void;
    f.setRead(async () => {
        await new Promise<void>((resolve) => {
            release = resolve;
        });
        return f.route.installation.observation!.report;
    });
    const calls = await Promise.all(Array.from({ length: 96 }, () => f.routes.resolve("site-a", "ulvia/catalog")));
    expect(calls.every((route) => route!.installation.revision === 2)).toBeTrue();
    expect(f.probes()).toBe(1);
    f.tick();
    let settled = false;
    const expired = f.routes.resolve("site-a", "ulvia/catalog").then((route) => {
        settled = true;
        return route;
    });
    await Bun.sleep(0);
    expect(settled).toBeFalse();
    release();
    expect((await expired)!.installation.revision).toBe(3);
});

test("a failed background renewal retains backoff without extending hard validity", async () => {
    const f = await fixture();
    f.route.installation.observation!.observedAt = new Date(Date.now() - 31_000).toISOString();
    f.fail();
    await f.routes.resolve("site-a", "ulvia/catalog");
    await Bun.sleep(0);
    await f.routes.resolve("site-a", "ulvia/catalog");
    expect(f.probes()).toBe(1);
    expect(f.failures()).toBe(1);
    f.tick();
    const expired = await f.routes.resolve("site-a", "ulvia/catalog");
    expect(expired!.installation.observation!.observedAt).toBe(f.route.installation.observation!.observedAt);
    expect(f.probes()).toBe(2);
});

test("background probes have a global pending bound and remain isolated by instance", async () => {
    const f = await fixture();
    f.route.installation.observation!.observedAt = new Date(Date.now() - 31_000).toISOString();
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
        release = resolve;
    });
    f.setRead(async () => {
        await pending;
        return f.route.installation.observation!.report;
    });
    await Promise.all(Array.from({ length: 80 }, (_, index) => f.routes.resolve(`site-${index}`, "ulvia/catalog")));
    expect(f.probes()).toBe(64);
    // The same installation ID in another instance must have its own flight.
    expect(f.probes()).toBeGreaterThan(1);
    release();
    await Bun.sleep(0);
    await f.routes.resolve("site-extra", "ulvia/catalog");
    // Successful refreshes can make the fixture current; failed CAS probes have already released their slots.
    expect(f.failures()).toBe(63);
});

test("refresh probes retain the exact approved Source identity", async () => {
    const f = await fixture();
    const proof = {
        sourceId: "ulvia/catalog",
        version: "1.0.0",
        digest: `sha256:${"a".repeat(64)}`,
        hostname: "catalog.example.com",
    } as const;
    f.route.manifest.admission.manifest = { ...f.route.manifest.admission.manifest, source: proof };
    await f.routes.resolve("site-a", "ulvia/catalog");
    expect(f.sourceProof()).toEqual(proof);
    expect(f.probes()).toBe(1);
});
