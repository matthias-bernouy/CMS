import { expect } from "bun:test";
import type { connectClient } from "../../client";

export type Connection = Awaited<ReturnType<typeof connectClient>>;

export function invoke(
    connection: Connection,
    contract: string,
    capability: string,
    input: Record<string, unknown>,
    idempotencyKey?: string,
) {
    return connection.attempt(contract, capability, input, { idempotencyKey });
}

export async function operation(connection: Connection, operationId: string) {
    for (let attempt = 0; attempt < 50; attempt++) {
        const result = await connection.call("ulvia/cms.installations", "get-operation", { operationId });
        if (["succeeded", "failed"].includes(result.status)) {
            return result;
        }
        await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error(`Operation ${operationId} did not finish within the bounded polling budget`);
}

export function refusal(result: Awaited<ReturnType<Connection["attempt"]>>, code: string) {
    expect(result.kind).toBe("refusal");
    if (result.kind !== "refusal") {
        throw new Error("Expected a native HTTP refusal");
    }
    expect(result.error.code).toBe(code);
    const output = result.error.output as { message: string; diagnostics?: unknown[] };
    expect(output.message.length).toBeGreaterThan(0);
    return output;
}

export async function stage<T>(name: string, work: () => Promise<T>) {
    const started = performance.now();
    try {
        const result = await work();
        console.log(`PASS ${name}: ${(performance.now() - started).toFixed(1)} ms`);
        return result;
    } catch (error) {
        throw new Error(`${name}: ${String(error)}`, { cause: error });
    }
}
