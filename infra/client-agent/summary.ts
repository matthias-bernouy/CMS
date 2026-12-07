import type { Variant } from "./runner/types";
export type TrialRow = {
    variant: Variant;
    mission: string;
    durationMs: number;
    usage: Record<string, number> | null;
    score: { passed: boolean; traces: { layer?: string }[] };
};
export function summarizeTrials(
    plan: Record<string, unknown>,
    rows: readonly TrialRow[],
    variants: readonly Variant[],
) {
    const rates = plan.estimatedCreditRates as
        | { input: number; cachedInput: number; output: number }
        | null
        | undefined;
    const median = (values: number[]) => {
        const sorted = values.toSorted((a, b) => a - b);
        return sorted.length
            ? (sorted[Math.floor((sorted.length - 1) / 2)]! + sorted[Math.floor(sorted.length / 2)]!) / 2
            : null;
    };
    return {
        ...plan,
        finishedAt: new Date().toISOString(),
        completed: rows.length,
        complete: rows.length === plan.trials,
        variants: variants.map((variant) => {
            const group = rows.filter((row) => row.variant === variant);
            return {
                variant,
                trials: group.length,
                passed: group.filter((row) => row.score.passed).length,
                medianDurationMs: median(group.map((row) => row.durationMs)),
                usageMissingTrials: group.filter((row) => !row.usage).length,
                gatewayCalls: group.reduce(
                    (sum, row) =>
                        sum + row.score.traces.filter((trace: { layer?: string }) => trace.layer === "gateway").length,
                    0,
                ),
                mcpRpcCalls: group.reduce(
                    (sum, row) =>
                        sum + row.score.traces.filter((trace: { layer?: string }) => trace.layer === "mcp").length,
                    0,
                ),
                estimatedCreditsAtPublishedRates:
                    rates && group.every((row) => row.usage)
                        ? group.reduce(
                              (sum, row) =>
                                  sum +
                                  ((row.usage!.input_tokens! - row.usage!.cached_input_tokens!) * rates.input +
                                      row.usage!.cached_input_tokens! * rates.cachedInput +
                                      row.usage!.output_tokens! * rates.output) /
                                      1_000_000,
                              0,
                          )
                        : null,
                tokens: group.reduce(
                    (sum, row) => ({
                        input: sum.input + (row.usage?.input_tokens ?? 0),
                        cachedInput: sum.cachedInput + (row.usage?.cached_input_tokens ?? 0),
                        output: sum.output + (row.usage?.output_tokens ?? 0),
                        reasoning: sum.reasoning + (row.usage?.reasoning_output_tokens ?? 0),
                    }),
                    { input: 0, cachedInput: 0, output: 0, reasoning: 0 },
                ),
            };
        }),
    };
}
