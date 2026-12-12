import { expect, test } from "bun:test";
import {
    parseSourceRuntimeReport,
    validateSourceRuntimeReport,
    assertSourceRuntimeReady,
} from "@bernouy/ulvia-sources/runtime";
import { nativeStateFixture } from "./fixture";

test("runtime observations bind exact Source, runtime, account and build range without granting authority", async () => {
    const { source, installation, report } = await nativeStateFixture();
    expect(validateSourceRuntimeReport(report, installation, source)).toEqual(report);
    for (const patch of [
        { instanceId: "runtime:foreign" },
        { account: { ...report.account, id: "account:foreign" } },
        { source: { ...report.source, sourceId: "other/notes" } },
        { source: { ...report.source, version: "1.0.1" } },
        { source: { ...report.source, digest: `sha256:${"b".repeat(64)}` } },
        { build: { ...report.build, version: "2.0.0" } },
        { authorityId: "foreign/authority" },
        { implementations: [] },
        { protocol: "ulvia-provider/v1" },
    ]) {
        expect(() => validateSourceRuntimeReport({ ...report, ...patch }, installation, source)).toThrow();
    }
    for (const field of Object.keys(report)) {
        const value = { ...report };
        Reflect.deleteProperty(value, field);
        expect(() => parseSourceRuntimeReport(value), field).toThrow();
    }
    expect(Object.isFrozen(report)).toBe(false);
});

test("readiness requires an enabled installation and a fresh CMS-owned observation", async () => {
    const { source, installation, report } = await nativeStateFixture();
    const observed = { observedAt: "2026-12-12T00:00:00Z", report };
    const clock = { now: "2026-12-12T00:00:01Z", maxAgeMs: 1000 };
    expect(assertSourceRuntimeReady(installation, source, observed, clock)).toEqual(report);
    expect(() =>
        assertSourceRuntimeReady({ ...installation, updatedAt: "2026-12-12T00:00:02Z" }, source, observed, clock),
    ).toThrow();
    expect(() =>
        assertSourceRuntimeReady(
            {
                ...installation,
                approval: { ...installation.approval, approvedAt: "2026-12-12T00:00:01Z" },
                updatedAt: clock.now,
            },
            source,
            observed,
            clock,
        ),
    ).toThrow();
    for (const patch of [
        { now: "2026-12-12T00:00:01.001Z" },
        { now: "2026-12-11T23:59:59Z" },
        { maxAgeMs: -1 },
        { maxAgeMs: Number.NaN },
    ]) {
        expect(() => assertSourceRuntimeReady(installation, source, observed, { ...clock, ...patch })).toThrow();
    }
    for (const status of ["disabled", "revoked"] as const) {
        expect(() => assertSourceRuntimeReady({ ...installation, status }, source, observed, clock)).toThrow();
    }
    for (const status of ["unavailable", "setup-required"] as const) {
        expect(() =>
            assertSourceRuntimeReady(installation, source, { ...observed, report: { ...report, status } }, clock),
        ).toThrow("not ready");
    }
    expect(() =>
        assertSourceRuntimeReady(installation, source, { ...observed, privateField: true } as never, clock),
    ).toThrow();
});
