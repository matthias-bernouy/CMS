import { expect, test } from "bun:test";
import { summarizeTrials } from "../../../../infra/client-agent/summary";
test("benchmark summaries keep failures and unreported usage visible", () => {
    const summary = summarizeTrials(
        { trials: 3, estimatedCreditRates: { input: 2.5, cachedInput: 0.25, output: 12.5 } },
        [
            {
                variant: "sdk",
                mission: "read",
                durationMs: 10,
                score: { passed: true, traces: [{ layer: "gateway" }] },
                usage: { input_tokens: 100, cached_input_tokens: 80, output_tokens: 5 },
            },
            {
                variant: "sdk",
                mission: "read",
                durationMs: 20,
                score: { passed: false, traces: [] },
                usage: { input_tokens: 50, cached_input_tokens: 0, output_tokens: 10 },
            },
            { variant: "sdk", mission: "read", durationMs: 30, score: { passed: true, traces: [] }, usage: null },
        ],
        ["sdk"],
    );
    expect(summary.variants[0]!.estimatedCreditsAtPublishedRates).toBeNull();
    const known = summarizeTrials(
        { trials: 1, estimatedCreditRates: { input: 2.5, cachedInput: 0.25, output: 12.5 } },
        [
            {
                variant: "sdk",
                mission: "read",
                durationMs: 1,
                score: { passed: true, traces: [] },
                usage: { input_tokens: 100, cached_input_tokens: 80, output_tokens: 5 },
            },
        ],
        ["sdk"],
    );
    expect(known.variants[0]!.estimatedCreditsAtPublishedRates).toBeCloseTo(
        (20 * 2.5 + 80 * 0.25 + 5 * 12.5) / 1_000_000,
        10,
    );
    expect(summary.variants[0]).toMatchObject({
        trials: 3,
        passed: 2,
        usageMissingTrials: 1,
        gatewayCalls: 1,
        tokens: { input: 150, cachedInput: 80, output: 15 },
    });
});
