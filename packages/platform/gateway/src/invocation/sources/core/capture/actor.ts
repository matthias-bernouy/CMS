import type { SourceGatewayActor, SourceBinaryBody, SourceTargetPin } from "../interfaces/invocation";
import { parseSourceInvocationActor } from "cms-gateway/protocol/source/claims";
import { fields, identifier, digest, text } from "cms-gateway/protocol/source/fields";
import { parseSourceReference } from "@bernouy/ulvia-sources/runtime";
import { isResourceId } from "@bernouy/resource-identity";

export function gatewayActor(value: unknown): SourceGatewayActor {
    const row = value as Record<string, unknown>;
    const { authorizationRevision, ...wire } = row;
    const actor = parseSourceInvocationActor(wire);
    if (authorizationRevision !== undefined) {
        if (
            !["user", "administrator"].includes(actor.kind) ||
            !Number.isSafeInteger(authorizationRevision) ||
            (authorizationRevision as number) < 0
        ) {
            throw new TypeError("Invalid Source actor authorization revision");
        }
        return Object.freeze({ ...actor, authorizationRevision: authorizationRevision as number });
    }
    return actor;
}
export function binaryBody(value: unknown): SourceBinaryBody | undefined {
    if (value === undefined) {
        return;
    }
    if (
        !value ||
        typeof value !== "object" ||
        Object.values(Object.getOwnPropertyDescriptors(value)).some((field) => !("value" in field))
    ) {
        throw new TypeError("Invalid Source binary body");
    }
    const row = fields(value, ["stream"], ["contentLength", "contentType"]);
    if (
        !(row.stream instanceof ReadableStream) ||
        row.stream.locked ||
        (row.contentLength !== undefined &&
            (!Number.isSafeInteger(row.contentLength) || (row.contentLength as number) < 0))
    ) {
        throw new TypeError("Invalid Source binary stream metadata");
    }
    return Object.freeze({
        stream: row.stream,
        ...(row.contentLength === undefined ? {} : { contentLength: row.contentLength as number }),
        ...(row.contentType === undefined ? {} : { contentType: text(row.contentType, /^[\x20-\x7e]{1,256}$/u) }),
    });
}
export function expectedTarget(value: unknown): SourceTargetPin | undefined {
    if (value === undefined) {
        return;
    }
    const row = fields(value, [
        "authorityId",
        "source",
        "requested",
        "installationId",
        "authorityDigest",
        "runtimeInstanceId",
        "accountId",
        "endpoint",
    ]);
    const endpoint = text(row.endpoint, /^https?:\/\/[^\s]{1,2040}$/u);
    if (new URL(endpoint).origin !== endpoint || !isResourceId(row.authorityId)) {
        throw new TypeError("Invalid Source target endpoint");
    }
    return Object.freeze({
        authorityId: row.authorityId as string,
        source: parseSourceReference(row.source),
        requested: parseSourceReference(row.requested),
        installationId: identifier(row.installationId),
        authorityDigest: digest(row.authorityDigest),
        runtimeInstanceId: identifier(row.runtimeInstanceId),
        accountId: identifier(row.accountId),
        endpoint,
    });
}
