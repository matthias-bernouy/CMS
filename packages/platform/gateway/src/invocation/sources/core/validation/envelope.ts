import type { GatewayTransportResponse } from "cms-gateway/invocation/interfaces/Invocation";
import { snapshotHeaders, RESPONSE_HEADERS } from "cms-gateway/protocol/http/headers";
import { decodeSessionEffect, encodeSessionEffect } from "cms-gateway/protocol/TrustedCapabilityEffects";

/** Protocol adapters may add status/representation metadata, never arbitrary browser authority. */
export function captureSourceOutcome(value: GatewayTransportResponse): GatewayTransportResponse {
    if (
        !value ||
        typeof value !== "object" ||
        Array.isArray(value) ||
        Object.values(Object.getOwnPropertyDescriptors(value)).some((field) => !("value" in field)) ||
        (value.status !== undefined && (!Number.isInteger(value.status) || value.status < 200 || value.status > 599)) ||
        (value.bytes !== undefined && !(value.bytes instanceof Uint8Array)) ||
        (value.stream !== undefined && (!(value.stream instanceof ReadableStream) || value.stream.locked)) ||
        (value.errorCode !== undefined &&
            (typeof value.errorCode !== "string" || !/^[A-Z][A-Z0-9_]{0,127}$/u.test(value.errorCode))) ||
        (value.notModified !== undefined && value.notModified !== true)
    ) {
        throw new TypeError("Invalid Source outcome metadata");
    }
    return Object.freeze({
        ...value,
        ...(value.responseHeaders === undefined
            ? {}
            : { responseHeaders: snapshotHeaders(value.responseHeaders, RESPONSE_HEADERS) }),
        ...(value.responseEffect === undefined
            ? {}
            : { responseEffect: Object.freeze(decodeSessionEffect(encodeSessionEffect(value.responseEffect))!) }),
    });
}
