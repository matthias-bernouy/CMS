class ExecutionCapacityError extends Error {}
/** One shared pool per Provider process, independent of the number of open CMS instances. */
export class ExecutionCapacity {
    readonly inference = new InferenceCapacity();
    private readonly active = new Map<string, number>();
    claim(kind: "javascript", maximum: number) {
        const active = this.active.get(kind) ?? 0;
        if (active >= maximum) {
            throw new ExecutionCapacityError("Host execution capacity reached");
        }
        this.active.set(kind, active + 1);
        let released = false;
        return () => {
            if (!released) {
                released = true;
                this.active.set(kind, (this.active.get(kind) ?? 1) - 1);
            }
        };
    }
}

class InferenceCapacity {
    private active = 0;
    private readonly waiting: Array<{
        resolve: () => void;
        reject: (error: unknown) => void;
        signal: AbortSignal;
        cancel: () => void;
    }> = [];
    constructor(private readonly maximum = 2) {}
    async run<T>(signal: AbortSignal, execute: () => Promise<T>): Promise<T> {
        signal.throwIfAborted();
        if (this.active >= this.maximum) {
            if (this.waiting.length >= 64) {
                throw new Error("Host inference queue is full");
            }
            await new Promise<void>((resolve, reject) => {
                const entry = {
                    resolve,
                    reject,
                    signal,
                    cancel: () => {
                        const index = this.waiting.indexOf(entry);
                        if (index >= 0) {
                            this.waiting.splice(index, 1);
                        }
                        reject(signal.reason ?? new Error("Inference cancelled"));
                    },
                };
                this.waiting.push(entry);
                signal.addEventListener("abort", entry.cancel, { once: true });
                if (signal.aborted) {
                    entry.cancel();
                }
            });
        } else {
            this.active++;
        }
        try {
            signal.throwIfAborted();
            return await execute();
        } finally {
            const next = this.waiting.shift();
            if (next) {
                next.signal.removeEventListener("abort", next.cancel);
                next.resolve();
            } else {
                this.active--;
            }
        }
    }
}
