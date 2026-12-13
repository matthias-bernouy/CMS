import type { SourceInstallationCandidate } from "@bernouy/repository/sources/runtime";
import { mountInstanceSource } from "./mount";
import type { SourceHostResource, SourceHostLease } from "@bernouy/ulvia-provider/sources";
import { parseSourceInstallationReference, assertSourceScope } from "@bernouy/ulvia-sources/runtime";
import type { SourceInstallationReference, StoredSourceInstallation } from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { NativeInstanceSourceHostOptions } from "./interfaces";
import { observeMountedSource } from "./observation";
import { officialSourceIdentity } from "../../../../instances/system/execution/sources/identity";

/** One ordinary instance's native receivers. Opening never approves, pairs or repairs persisted authority. */
export class NativeInstanceSourceHost {
    readonly #resources = new Map<string, { resource: SourceHostResource; row: StoredSourceInstallation }>();
    readonly #options: NativeInstanceSourceHostOptions;
    #preparation?: Promise<boolean>;
    #closed = false;
    #refreshing?: Promise<void>;
    #timer?: ReturnType<typeof setInterval>;

    constructor(options: NativeInstanceSourceHostOptions) {
        const { operations, schemaVersions } = options.execution;
        this.#options = Object.freeze({
            ...options,
            credentials: Object.freeze({ read: options.credentials.read.bind(options.credentials) }),
            scope: Object.freeze({ ...options.scope }),
            build: Object.freeze({ ...options.build }),
            services: Object.freeze({ ...options.services }),
            execution: Object.freeze({
                ...options.execution,
                ...(operations
                    ? {
                          operations: Object.freeze({
                              register: operations.register.bind(operations),
                              enqueue: operations.enqueue.bind(operations),
                          }),
                      }
                    : {}),
                ...(schemaVersions
                    ? { schemaVersions: Object.freeze({ seal: schemaVersions.seal.bind(schemaVersions) }) }
                    : {}),
            }),
            mount: options.mount.bind(options),
            clock: options.clock.bind(options),
            retain: options.retain.bind(options),
            reportFailure: options.reportFailure.bind(options),
        });
    }

    /** No predecessor selection lookup: an absent native head is never an executable native realm. */
    prepare(): Promise<boolean> {
        if (this.#closed) {
            return Promise.reject(new Error("Source host is closed"));
        }
        return (this.#preparation ??= this.#prepare());
    }

    async open(value: SourceInstallationReference): Promise<SourceHostLease | null> {
        const reference = parseSourceInstallationReference(value);
        assertSourceScope(this.#options.scope, reference);
        if (!(await this.prepare()) || this.#closed) {
            return null;
        }
        const entry = this.#resources.get(reference.sourceId);
        if (!entry || entry.row.installation.id !== reference.installationId) {
            return null;
        }
        const current = await this.#options.gateway.installations.get(reference);
        if (
            !current ||
            canonicalizeIJson(current.installation.approval.source) !== canonicalizeIJson(entry.resource.source) ||
            current.installation.authorityId !== entry.resource.scope.authorityId ||
            current.installation.accountId !== entry.resource.scope.accountId ||
            current.installation.runtimeInstanceId !== entry.resource.scope.runtimeInstanceId ||
            current.installation.endpoint !== this.#options.endpoint ||
            canonicalizeIJson(current.installation.configuration) !==
                canonicalizeIJson(entry.row.installation.configuration) ||
            current.installation.status === "revoked"
        ) {
            return null;
        }
        entry.row = current;
        const release = this.#options.retain();
        return { resource: entry.resource, release };
    }

    async activate(): Promise<boolean> {
        if (!(await this.prepare())) {
            return false;
        }
        await this.refresh();
        if (!this.#closed && !this.#timer) {
            this.#timer = setInterval(() => {
                void this.refresh().catch(this.#options.reportFailure);
            }, 25_000);
            this.#timer.unref();
        }
        return true;
    }

    refresh(): Promise<void> {
        return (this.#refreshing ??= this.#refresh().finally(() => {
            this.#refreshing = undefined;
        }));
    }

    async #refresh() {
        const failures: unknown[] = [];
        for (const entry of this.#resources.values()) {
            if (this.#closed) {
                return;
            }
            try {
                await observeMountedSource(this.#options, entry, () => !this.#closed);
            } catch (error) {
                failures.push(error);
            }
        }
        if (failures.length) {
            throw new AggregateError(failures, "Mounted Source observations failed");
        }
    }

    async #prepare(): Promise<boolean> {
        const { gateway, scope } = this.#options;
        const selected = await gateway.selections.get(scope);
        if (!selected) {
            return false;
        }
        if (selected.selections.length > 128) {
            throw new Error("Source host inventory exceeds its bound");
        }
        let after: string | undefined;
        let scanned = 0;
        let bytes = 0;
        do {
            const page = await gateway.installations.page({ limit: 100, ...(after ? { after } : {}) });
            for (const row of page.items) {
                if (++scanned > 256) {
                    throw new Error("Source host installation inventory exceeds its bound");
                }
                // External Sources execute in their own host. They are never mounted using official business adapters.
                if (
                    row.installation.endpoint !== this.#options.endpoint ||
                    row.installation.accountId !== this.#options.accountId ||
                    row.installation.status === "revoked"
                ) {
                    continue;
                }
                const pin = row.installation.approval.source;
                const reference = { ...scope, sourceId: pin.sourceId, installationId: row.installation.id };
                if (
                    this.#resources.has(pin.sourceId) ||
                    row.installation.authorityId !== this.#options.authorityId ||
                    row.installation.runtimeInstanceId !== officialSourceIdentity(reference).runtimeInstanceId
                ) {
                    throw new Error("Local Source installations are ambiguous or have a foreign runtime identity");
                }
                bytes += Buffer.byteLength(canonicalizeIJson(row));
                if (this.#resources.size >= 128 || bytes > 4 * 1024 * 1024) {
                    throw new Error("Source host mounted inventory exceeds its byte or count bound");
                }
                await this.#mount(reference, row);
            }
            after = page.nextCursor;
        } while (after);
        return true;
    }

    /** Only an unopened transition composition may exercise code before its first local approval. */
    async preview(candidate: SourceInstallationCandidate) {
        assertSourceScope(candidate, this.#options.scope);
        if (
            this.#closed ||
            this.#preparation ||
            candidate.accountId !== this.#options.accountId ||
            candidate.authorityId !== this.#options.authorityId ||
            candidate.endpoint !== this.#options.endpoint
        ) {
            throw new Error("Local Source preview is unavailable");
        }
        const { report } = await mountInstanceSource(this.#options, candidate);
        return report;
    }

    async #mount(reference: SourceInstallationReference, row: StoredSourceInstallation) {
        const { resource } = await mountInstanceSource(this.#options, {
            ...row.installation,
            source: row.installation.approval.source,
        });
        this.#resources.set(reference.sourceId, { resource, row });
    }

    async close(): Promise<void> {
        this.#closed = true;
        clearInterval(this.#timer);
        await Promise.allSettled([this.#preparation, this.#refreshing]);
        this.#resources.clear();
    }
}
