import type { PiAction } from "./state";
export type PiProposal = {
    action: Omit<PiAction, "executionId" | "result" | "timestamp">;
    complete: (result: string) => void;
};
/** One model boundary and one host execution at a time; no speculative model request across a host checkpoint. */
export class PiChannel {
    private proposals: PiProposal[] = [];
    private waiting = Promise.withResolvers<void>();
    private permit = Promise.withResolvers<void>();
    private failure: unknown;
    private opened = false;
    private pending = new Set<(result: string) => void>();
    allow() {
        this.opened = true;
        this.permit.resolve();
    }
    pause() {
        this.opened = false;
        this.permit = Promise.withResolvers<void>();
    }
    async beforeModel(signal: AbortSignal) {
        signal.throwIfAborted();
        if (!this.opened) {
            await this.permit.promise;
        }
        signal.throwIfAborted();
        if (this.failure) {
            throw this.failure;
        }
    }
    async tool(action: PiProposal["action"]) {
        if (this.failure) {
            throw this.failure;
        }
        return new Promise<string>((resolve) => {
            const complete = (result: string) => {
                this.pending.delete(complete);
                resolve(result);
            };
            this.pending.add(complete);
            const proposal = { action, complete };
            this.proposals.push(proposal);
            this.waiting.resolve();
        });
    }
    async next() {
        if (this.failure) {
            throw this.failure;
        }
        if (!this.proposals.length) {
            await this.waiting.promise;
        }
        if (this.failure) {
            throw this.failure;
        }
        const next = this.proposals.shift()!;
        this.waiting = Promise.withResolvers<void>();
        return next;
    }
    fail(error: unknown) {
        this.failure = error;
        this.permit.resolve();
        this.waiting.resolve();
        for (const complete of this.pending) {
            complete("Host coordinator retired; no action was replayed.");
        }
    }
}
