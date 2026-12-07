import type { CapabilitySummary } from "../interfaces/client";

/** Each caller can leave a shared load; only its last cancellation aborts transport. */
export class PendingDescription {
    readonly controller = new AbortController();
    readonly promise: Promise<CapabilitySummary>;
    private consumers = 0;
    constructor(load: (signal: AbortSignal) => Promise<CapabilitySummary>) {
        this.promise = Promise.resolve().then(() => {
            this.controller.signal.throwIfAborted();
            return load(this.controller.signal);
        });
    }
    wait(signal?: AbortSignal): Promise<CapabilitySummary> {
        signal?.throwIfAborted();
        this.consumers += 1;
        return new Promise((resolve, reject) => {
            let waiting = true;
            const leave = () => {
                if (!waiting) {
                    return false;
                }
                waiting = false;
                this.consumers -= 1;
                signal?.removeEventListener("abort", cancel);
                return true;
            };
            const cancel = () => {
                if (leave()) {
                    if (this.consumers === 0) {
                        this.controller.abort(signal!.reason);
                    }
                    reject(signal!.reason);
                }
            };
            signal?.addEventListener("abort", cancel, { once: true });
            this.promise.then(
                (value) => {
                    if (leave()) {
                        resolve(value);
                    }
                },
                (error) => {
                    if (leave()) {
                        reject(error);
                    }
                },
            );
            if (signal?.aborted) {
                cancel();
            }
        });
    }
}
