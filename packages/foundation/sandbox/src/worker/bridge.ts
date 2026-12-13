import type { workerChannel } from "./channel";
import { WorkspaceBridgeRefusal } from "./refusal";

/** Serialize concurrent guest calls on this ordered, execution-bound channel. Never replay a call. */
export function workspaceBridgeChannel(
    channel: ReturnType<typeof workerChannel>,
    requestId: string,
    signal: AbortSignal,
) {
    let sequence = 0;
    let queued = 0;
    let tail = Promise.resolve();
    return (method: string, args: unknown[]) => {
        if (queued >= 64) {
            return Promise.reject(
                new WorkspaceBridgeRefusal(
                    "Too many concurrent SDK requests; await outstanding calls before continuing.",
                ),
            );
        }
        queued++;
        const result = tail.then(async () => {
            signal.throwIfAborted();
            const id = ++sequence;
            await channel.send({ type: "bridge", requestId, id, method, args });
            const response = await channel.next();
            if (
                response.type !== "bridge-result" ||
                response.requestId !== requestId ||
                response.id !== id ||
                Object.keys(response).length !== 5
            ) {
                channel.close();
                throw new Error("Stale worker bridge response");
            }
            if (response.error !== null) {
                if (typeof response.error !== "string" || response.error.length > 8192) {
                    channel.close();
                    throw new Error("Invalid worker bridge refusal");
                }
                throw new WorkspaceBridgeRefusal(response.error);
            }
            return response.value;
        });
        tail = result
            .then(
                () => {},
                () => {},
            )
            .finally(() => {
                queued--;
            });
        return result;
    };
}
