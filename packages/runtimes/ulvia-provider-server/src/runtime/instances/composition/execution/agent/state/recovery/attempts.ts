import { createHash } from "node:crypto";
import { WorkspaceBridgeRefusal } from "@bernouy/sandbox/worker";
type Intent = {
    contractId: string;
    version: string;
    capabilityId: string;
    input: Record<string, unknown>;
    binaryDigest?: string;
    binaryContentType?: string;
};
type Attempt = {
    digest: string;
    contractId: string;
    capabilityId: string;
    key?: string;
    natural: boolean;
    submissions: number;
};
/** A missing command result protects that intent, without blocking discovery or independent work. */
export class AgentCommandAttempts {
    private readonly pending = new Map<string, Attempt>();
    begin(intent: Intent, key?: string, natural = false): Attempt {
        const encoded = JSON.stringify(intent, (_name, value) =>
            value && typeof value === "object" && !Array.isArray(value)
                ? Object.fromEntries(
                      Object.keys(value)
                          .sort()
                          .map((name) => [name, value[name]]),
                  )
                : value,
        );
        const digest = createHash("sha256").update(encoded).digest("hex");
        const previous = this.pending.get(digest);
        if (previous) {
            if (!previous.key && !previous.natural) {
                throw new WorkspaceBridgeRefusal(
                    "This exact non-idempotent command has no confirmed result. Inspect current resources or its operation receipt before deciding how to proceed. Other SDK calls remain available; this command was not dispatched again.",
                );
            }
            // Never replace a lost request's key, including when a caller supplies a new key.
            previous.submissions++;
            return previous;
        }
        if (this.pending.size >= 128) {
            throw new WorkspaceBridgeRefusal(
                "Too many command results need inspection. Discovery and reads remain available; no new command was dispatched.",
            );
        }
        const attempt = {
            digest,
            contractId: intent.contractId,
            capabilityId: intent.capabilityId,
            key,
            natural,
            submissions: 1,
        };
        this.pending.set(digest, attempt);
        return attempt;
    }
    refusedBeforeDispatch(attempt?: Attempt) {
        if (attempt && --attempt.submissions === 0) {
            this.confirm(attempt);
        }
    }
    confirm(attempt?: Attempt) {
        if (attempt && this.pending.get(attempt.digest) === attempt) {
            this.pending.delete(attempt.digest);
        }
    }
    list() {
        return [...this.pending.values()].map(({ digest, contractId, capabilityId }) => ({
            digest,
            contractId,
            capabilityId,
        }));
    }
}
