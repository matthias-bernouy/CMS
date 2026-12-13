import { createHash } from "node:crypto";
import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import { parseSourceReference, assertSourceScope } from "@bernouy/ulvia-sources/runtime";
import { fields, snapshot, identifier, text } from "cms-gateway/protocol/source/fields";
import { isLoopbackLiteral } from "cms-gateway/invocation/node-http/addressPolicy";
import type { SourceReturnConnectionOwner, SourceReturnConnection } from "./interfaces";

export const MAX_SOURCE_RETURN_BYTES = 8192;
export function returnConnectionOwner(value: unknown): SourceReturnConnectionOwner {
    const row = fields(snapshot(value), ["instanceId", "siteId", "source", "runtimeInstanceId", "accountId"]);
    const owner = {
        instanceId: identifier(row.instanceId),
        siteId: identifier(row.siteId),
        source: parseSourceReference(row.source),
        runtimeInstanceId: identifier(row.runtimeInstanceId),
        accountId: identifier(row.accountId),
    };
    assertSourceScope(owner, owner);
    return deepFreeze(owner);
}
export function returnConnectionGeneration(value: unknown, incrementable = false): number {
    if (!Number.isSafeInteger(value) || (value as number) < 1 || (incrementable && value === Number.MAX_SAFE_INTEGER)) {
        throw new TypeError("Invalid native Source return generation");
    }
    return value as number;
}
export function returnConnectionOrigin(value: unknown, allowPrivateHttp: boolean): string {
    if (typeof value !== "string" || value.length > 2048) {
        throw new TypeError("Invalid native Gateway origin");
    }
    const url = new URL(value);
    if (
        value !== url.origin ||
        url.username ||
        url.password ||
        (url.protocol !== "https:" &&
            !(url.protocol === "http:" && (isLoopbackLiteral(url.hostname) || allowPrivateHttp)))
    ) {
        throw new TypeError("Native Gateway requires a canonical HTTPS origin or an explicitly owned HTTP network");
    }
    return value;
}
export function returnConnectionKey(owner: SourceReturnConnectionOwner, installationId: string): string {
    return (
        "SOURCE_RETURN_V1_" +
        createHash("sha256")
            .update("ulvia-source-return-key/v1\0")
            .update(
                canonicalizeIJson({
                    ...owner,
                    source: owner.source.sourceId,
                    installationId: identifier(installationId),
                }),
            )
            .digest("hex")
    );
}
export function parseReturnConnection(
    raw: string,
    owner: SourceReturnConnectionOwner,
    allowPrivateHttp: boolean,
): SourceReturnConnection {
    const row = fields(
        parseStrictJson(raw, MAX_SOURCE_RETURN_BYTES, 12),
        ["format", "owner", "installationId", "gatewayOrigin", "generation", "status"],
        ["token"],
    );
    const storedOwner = returnConnectionOwner(row.owner);
    if (
        row.format !== "ulvia-source-return/v1" ||
        (row.status !== "active" && row.status !== "revoked") ||
        (row.status === "active") !== Object.hasOwn(row, "token") ||
        canonicalizeIJson(row) !== raw ||
        canonicalizeIJson({ ...storedOwner, source: storedOwner.source.sourceId }) !==
            canonicalizeIJson({ ...owner, source: owner.source.sourceId })
    ) {
        throw new TypeError("Native Source return state disagrees with its format or authenticated scope");
    }
    const identity = {
        format: "ulvia-source-return/v1",
        owner: storedOwner,
        installationId: identifier(row.installationId),
        gatewayOrigin: returnConnectionOrigin(row.gatewayOrigin, allowPrivateHttp),
        generation: returnConnectionGeneration(row.generation),
    } as const;
    return row.status === "active"
        ? deepFreeze({ ...identity, status: "active", token: text(row.token, /^[\x21-\x7e]{32,512}$/u) })
        : deepFreeze({ ...identity, status: "revoked" });
}

export class SourceReturnConnectionConflict extends Error {
    constructor() {
        super("Native Source return connection revision conflict");
        this.name = "SourceReturnConnectionConflict";
    }
}
