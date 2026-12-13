import type {
    SourceReturnConnectionOptions,
    SourceReturnConnectionConfiguration,
    SourceReturnConnection,
    ActiveSourceReturnConnection,
} from "./interfaces";
import {
    returnConnectionOwner,
    returnConnectionGeneration,
    returnConnectionOrigin,
    returnConnectionKey,
    parseReturnConnection,
    SourceReturnConnectionConflict,
} from "./records";
import { fields, snapshot, identifier, text } from "cms-gateway/protocol/source/fields";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";

/** Trusted host mutation port; only an authenticated, approved pairing workflow may call configure/revoke. */
export class SourceReturnConnections {
    private readonly owner;
    private readonly storage;
    private readonly allowPrivateHttp;
    constructor(value: SourceReturnConnectionOptions) {
        this.owner = returnConnectionOwner(value.owner);
        if (
            typeof value.storage?.get !== "function" ||
            typeof value.storage.compareAndSet !== "function" ||
            (value.allowPrivateHttp !== undefined && typeof value.allowPrivateHttp !== "boolean")
        ) {
            throw new TypeError("Native Source return connections require an encrypted scoped CAS store");
        }
        this.storage = Object.freeze({
            get: value.storage.get.bind(value.storage),
            compareAndSet: value.storage.compareAndSet.bind(value.storage),
        });
        this.allowPrivateHttp = value.allowPrivateHttp ?? false;
    }
    private async read(installationId: string) {
        const key = returnConnectionKey(this.owner, installationId);
        const raw = await this.storage.get(key);
        const current = raw === null ? null : parseReturnConnection(raw, this.owner, this.allowPrivateHttp);
        if (current && current.installationId !== installationId) {
            throw new TypeError("Native return state belongs to another installation");
        }
        return { key, raw, current };
    }
    async get(installationId: string): Promise<ActiveSourceReturnConnection | null> {
        const { current } = await this.read(identifier(installationId));
        if (!current || current.status === "revoked") {
            return null;
        }
        if (canonicalizeIJson(current.owner.source) !== canonicalizeIJson(this.owner.source)) {
            throw new TypeError("Native Source return connection requires explicit release review");
        }
        return current;
    }
    async configure(value: SourceReturnConnectionConfiguration) {
        const row = fields(snapshot(value), ["installationId", "gatewayOrigin", "generation", "token"]);
        const next: SourceReturnConnection = Object.freeze({
            format: "ulvia-source-return/v1",
            owner: this.owner,
            installationId: identifier(row.installationId),
            gatewayOrigin: returnConnectionOrigin(row.gatewayOrigin, this.allowPrivateHttp),
            generation: returnConnectionGeneration(row.generation, true),
            token: text(row.token, /^[\x21-\x7e]{32,512}$/u),
            status: "active",
        });
        const encoded = canonicalizeIJson(next);
        for (let attempt = 0; attempt < 4; attempt++) {
            const { key, raw, current } = await this.read(next.installationId);
            if (current?.status === "revoked") {
                throw new SourceReturnConnectionConflict();
            }
            if (current && current.generation >= next.generation) {
                if (canonicalizeIJson(current) !== encoded) {
                    throw new SourceReturnConnectionConflict();
                }
                return { installationId: next.installationId, generation: next.generation, configured: true as const };
            }
            if (await this.storage.compareAndSet(key, raw, encoded)) {
                return { installationId: next.installationId, generation: next.generation, configured: true as const };
            }
        }
        throw new SourceReturnConnectionConflict();
    }
    async revoke(installationId: string, expectedGeneration: number) {
        installationId = identifier(installationId);
        expectedGeneration = returnConnectionGeneration(expectedGeneration, true);
        for (let attempt = 0; attempt < 4; attempt++) {
            const { key, raw, current } = await this.read(installationId);
            if (current?.status === "revoked" && current.generation === expectedGeneration + 1) {
                return;
            }
            if (!current || current.status !== "active" || current.generation !== expectedGeneration) {
                throw new SourceReturnConnectionConflict();
            }
            const { token: _token, ...state } = current;
            const next = canonicalizeIJson({ ...state, status: "revoked", generation: expectedGeneration + 1 });
            if (await this.storage.compareAndSet(key, raw, next)) {
                return;
            }
        }
        throw new SourceReturnConnectionConflict();
    }
}
