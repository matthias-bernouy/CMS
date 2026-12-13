import { expect, test } from "bun:test";
import { connectionAdmission } from "../src/core/rate";
test("connection churn is rate limited while later task work remains possible", () => {
    let time = 0;
    const admit = connectionAdmission({ perSecond: 2, burst: 3 }, () => time);
    expect([admit(), admit(), admit(), admit()]).toEqual([true, true, true, false]);
    time = 500;
    expect(admit()).toBe(true);
    expect(admit()).toBe(false);
    time = 1_000_000;
    expect([admit(), admit(), admit(), admit()]).toEqual([true, true, true, false]);
    time += 30 * 86400000;
    expect(admit()).toBe(true);
});
test("invalid operator rates refuse without producing an admission function", () => {
    for (const rate of [
        { perSecond: 0, burst: 1 },
        { perSecond: 1, burst: 0 },
        { perSecond: 1025, burst: 1 },
        { perSecond: 1, burst: 4097 },
    ]) {
        expect(() => connectionAdmission(rate)).toThrow();
    }
});
