import { SourceMachineWindowExhausted } from "../../../../../../gateway/native/sources/authority/budget";
import { GatewayDispatchRejected } from "@bernouy/cms-gateway";
/** Only trusted refusal before destination dispatch permits a retry. Each attempt must build fresh authority/body. */
export async function beforeDispatchBackoff<T>(
    attempt: () => Promise<T>,
    signal: AbortSignal,
    waiting?: (milliseconds: number) => Promise<void>,
    sleep = (milliseconds: number) =>
        new Promise<void>((resolve, reject) => {
            const abort = () => {
                clearTimeout(timer);
                reject(signal.reason ?? new Error("Operation cancelled"));
            };
            const timer = setTimeout(() => {
                signal.removeEventListener("abort", abort);
                resolve();
            }, milliseconds);
            signal.addEventListener("abort", abort, { once: true });
            if (signal.aborted) {
                abort();
            }
        }),
): Promise<T> {
    let delay = 1000;
    for (;;) {
        signal.throwIfAborted();
        try {
            return await attempt();
        } catch (error) {
            if (
                !(error instanceof SourceMachineWindowExhausted) &&
                !(error instanceof GatewayDispatchRejected && error.code === "rate_limited")
            ) {
                throw error;
            }
            signal.throwIfAborted();
            await waiting?.(delay);
            await sleep(delay);
            delay = Math.min(5000, delay * 2);
        }
    }
}
