import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { UsageReference } from "../interfaces";

export const USAGE_LIMITS = Object.freeze({
    references: 100_000,
    referenceBytes: 32 * 1024 * 1024,
    documentBytes: 2 * 1024 * 1024,
    scannedBytes: 64 * 1024 * 1024,
    documents: 100_000,
    blocs: 100_000,
    edges: 1_000_000,
});
export class UsageLimitExceeded extends Error {}

/** Request-local evidence only: contexts separate Pages/states and catalogue declarations. */
export class UsageCollector {
    private readonly entries = new Map<string, UsageReference>();
    private readonly contributors = new Map<string, number>();
    private readonly reasons = new Set<string>();
    private bytes = 0;
    private scannedBytes = 0;
    private documents = 0;
    private blocs = 0;
    private edges = 0;

    constructor(
        private readonly enrich: (reference: UsageReference, context: string) => UsageReference = (reference) =>
            reference,
    ) {}

    unknown(message: string) {
        if (this.reasons.size < 1024) {
            this.reasons.add(message.slice(0, 4096));
        }
    }
    add(reference: UsageReference, context = reference.location) {
        reference = this.enrich(reference, context);
        const { location, ...identity } = reference;
        if (location.length > 4096) {
            throw new UsageLimitExceeded("Usage location limit exceeded (4096 UTF-16 units)");
        }
        const key = canonicalizeIJson(JSON.parse(JSON.stringify({ context, ...identity })));
        if (this.entries.has(key)) {
            return;
        }
        if (this.entries.size >= USAGE_LIMITS.references) {
            throw new UsageLimitExceeded(
                `Usage reference limit exceeded (${USAGE_LIMITS.references} unique references)`,
            );
        }
        const bytes = 2 * (key.length + JSON.stringify(reference).length) + 128;
        if (this.bytes + bytes > USAGE_LIMITS.referenceBytes) {
            throw new UsageLimitExceeded(
                `Usage reference byte limit exceeded (${USAGE_LIMITS.referenceBytes} estimated bytes)`,
            );
        }
        this.entries.set(key, reference);
        this.bytes += bytes;
        this.contributors.set(context, (this.contributors.get(context) ?? 0) + 1);
    }
    document(html: string) {
        if (html.length * 2 > USAGE_LIMITS.documentBytes) {
            throw new UsageLimitExceeded(`Usage document limit exceeded (${USAGE_LIMITS.documentBytes} UTF-16 bytes)`);
        }
        this.scannedBytes += html.length * 2;
        this.documents++;
        if (this.scannedBytes > USAGE_LIMITS.scannedBytes || this.documents > USAGE_LIMITS.documents) {
            throw new UsageLimitExceeded(
                `Usage scan limit exceeded (${USAGE_LIMITS.scannedBytes} UTF-16 bytes; ${USAGE_LIMITS.documents} documents)`,
            );
        }
    }
    bloc() {
        if (++this.blocs > USAGE_LIMITS.blocs) {
            throw new UsageLimitExceeded(`Usage Bloc expansion limit exceeded (${USAGE_LIMITS.blocs})`);
        }
    }
    edge() {
        if (++this.edges > USAGE_LIMITS.edges) {
            throw new UsageLimitExceeded(`Usage dependency edge limit exceeded (${USAGE_LIMITS.edges})`);
        }
    }
    result() {
        const references = [...this.entries]
            .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
            .map(([, ref]) => ref);
        const unknown = [...this.reasons].sort();
        if (unknown.some((reason) => reason.startsWith("Usage ") && reason.includes("limit exceeded"))) {
            unknown.push(
                `Usage retained ${references.length} unique references; expanded ${this.blocs} Blocs; scanned ${this.documents} documents (${this.scannedBytes} UTF-16 bytes). Counts are partial.`,
            );
            for (const [location, count] of [...this.contributors]
                .filter(([location]) => location.startsWith("page:"))
                .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0))
                .slice(0, 10)) {
                unknown.push(
                    `Usage contributor: ${location.slice(0, 3900)}; ${count} retained unique references (partial inventory).`,
                );
            }
        }
        return { references, unknown };
    }
}
