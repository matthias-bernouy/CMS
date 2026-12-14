import { expect, test } from "bun:test";
import { SourceGatewayError } from "@bernouy/cms-gateway/source";
import { SourceMachineWindowExhausted } from "../../../../src/runtime/gateway/native/sources/authority/budget";
import { GatewayDispatchRejected, GatewayError } from "@bernouy/cms-gateway";
import { beforeDispatchBackoff } from "../../../../src/runtime/instances/composition/execution/agent/state/recovery/backpressure";

test("only trusted pre-dispatch rate refusals wait, with bounded delay and fresh attempts", async () => {
    let tries = 0;
    const delays: number[] = [];
    const result = await beforeDispatchBackoff(
        async () => {
            if (++tries <= 5) {
                throw new GatewayDispatchRejected("rate_limited");
            }
            return "confirmed";
        },
        new AbortController().signal,
        undefined,
        async (delay) => {
            delays.push(delay);
        },
    );
    expect(result).toBe("confirmed");
    expect(tries).toBe(6);
    expect(delays).toEqual([1000, 2000, 4000, 5000, 5000]);
});
test("unknown outcomes, lookalike errors and revoked authority never repeat", async () => {
    for (const error of [
        new GatewayError("outcome_unknown", "missing reply"),
        new SourceGatewayError("rate_limited", "No proof of refusal before dispatch"),
        new SourceGatewayError("outcome_unknown", "Missing response", { cause: new SourceMachineWindowExhausted() }),
        new SourceGatewayError("not_authorized", "Access revoked"),
        new Error("rate_limited"),
        new GatewayDispatchRejected("not_authorized"),
    ]) {
        let tries = 0;
        await expect(
            beforeDispatchBackoff(async () => {
                tries++;
                throw error;
            }, new AbortController().signal),
        ).rejects.toBe(error);
        expect(tries).toBe(1);
    }
    let tries = 0;
    await expect(
        beforeDispatchBackoff(
            async () => {
                if (++tries === 1) {
                    throw new GatewayDispatchRejected("rate_limited");
                }
                throw new Error("Current grant revoked");
            },
            new AbortController().signal,
            undefined,
            async () => {},
        ),
    ).rejects.toThrow("revoked");
    expect(tries).toBe(2);
});
test("cancellation while waiting prevents dispatch and releases the timer", async () => {
    const controller = new AbortController();
    let tries = 0;
    await expect(
        beforeDispatchBackoff(
            async () => {
                tries++;
                throw new GatewayDispatchRejected("rate_limited");
            },
            controller.signal,
            async () => {
                controller.abort(new Error("Stopped"));
            },
        ),
    ).rejects.toThrow("Stopped");
    expect(tries).toBe(1);
});
