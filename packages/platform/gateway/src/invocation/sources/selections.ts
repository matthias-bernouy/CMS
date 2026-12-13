import { createHash } from "node:crypto";
import type {
    SourceScope,
    SourceSelectionReader,
    SourceSelectionStateHead,
    StoredSourceSelections,
    SourceSelection,
} from "@bernouy/ulvia-sources/runtime";
import { parseStoredSourceSelections } from "@bernouy/ulvia-sources/runtime";
import type { SourceReference } from "@bernouy/ulvia-sources";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { SourceMetadataEntry } from "./interfaces";
import type { SourceMetadataCache } from "./metadata";
import { SourceGatewayError } from "./errors";

interface SourceRouteAlias {
    readonly entry: SourceMetadataEntry;
    readonly selection: SourceSelection;
    readonly requested: SourceReference;
    readonly capabilities: SourceMetadataEntry["resolved"]["capabilities"];
    readonly events: SourceMetadataEntry["resolved"]["events"];
}
export interface SourceRouteGraph {
    readonly state: StoredSourceSelections;
    readonly head: SourceSelectionStateHead;
    readonly aliases: ReadonlyMap<string, SourceRouteAlias>;
}

/** One scope owns one bounded graph and at most one graph preparation. No live authorization is cached. */
export class SourceRouteSelections {
    private value?: SourceRouteGraph;
    private pending?: { key: string; value: Promise<SourceRouteGraph> };
    constructor(
        private readonly scope: SourceScope,
        private readonly reader: SourceSelectionReader,
        private readonly metadata: SourceMetadataCache,
    ) {}
    async get(head: SourceSelectionStateHead): Promise<SourceRouteGraph> {
        const key = `${head.revision}\0${head.stateDigest}`;
        if (this.value?.head.revision === head.revision && this.value.head.stateDigest === head.stateDigest) {
            return this.value;
        }
        if (this.pending?.key === key) {
            return this.pending.value;
        }
        if (this.pending) {
            throw new SourceGatewayError("stale_route", "Source selection graph preparation is busy");
        }
        const pending = this.load(head).then((value) => {
            this.value = value;
            return value;
        });
        this.pending = { key, value: pending };
        try {
            return await pending;
        } finally {
            if (this.pending?.value === pending) {
                this.pending = undefined;
            }
        }
    }
    private async load(head: SourceSelectionStateHead): Promise<SourceRouteGraph> {
        const found = await this.reader.get(this.scope);
        const state = parseStoredSourceSelections(this.scope, found);
        if (
            state.revision !== head.revision ||
            `sha256:${createHash("sha256").update(canonicalizeIJson(state)).digest("hex")}` !== head.stateDigest
        ) {
            throw new SourceGatewayError("stale_route", "Source selection body changed during metadata lookup");
        }
        const aliases = new Map<string, SourceRouteAlias>();
        let bytes = 0;
        let nodes = 0;
        let capabilities = 0;
        let events = 0;
        for (const selection of state.selections) {
            const entry = await this.metadata.get({
                sourceId: selection.sourceId,
                version: selection.version,
                digest: selection.digest,
            });
            bytes += entry.bytes;
            nodes += entry.resolved.lineage.length;
            if (bytes > 32 * 1024 * 1024 || nodes > 512) {
                throw new SourceGatewayError("limit_exceeded", "Selected Source graph exceeds its metadata bounds");
            }
            for (const [index, ancestor] of entry.resolved.lineage.entries()) {
                const id = ancestor.release.sourceId;
                if (aliases.has(id)) {
                    throw new SourceGatewayError("invalid_route", "Selected Sources have ambiguous API ancestry");
                }
                const owners = new Set(entry.resolved.lineage.slice(index).map(({ digest }) => digest));
                const effective = Object.freeze(
                    entry.resolved.capabilities.filter(({ owner }) => owners.has(owner.digest)),
                );
                capabilities += effective.length;
                const declarations = Object.freeze(
                    entry.resolved.events.filter(({ owner }) => owners.has(owner.digest)),
                );
                events += declarations.length;
                if (capabilities > 8192 || events > 8192) {
                    throw new SourceGatewayError(
                        "limit_exceeded",
                        "Selected Source aliases exceed their declaration bound",
                    );
                }
                aliases.set(
                    id,
                    Object.freeze({
                        entry,
                        selection,
                        capabilities: effective,
                        events: declarations,
                        requested: Object.freeze({
                            sourceId: id,
                            version: ancestor.release.version,
                            digest: ancestor.digest,
                        }),
                    }),
                );
            }
        }
        return Object.freeze({ state, head, aliases });
    }
}
