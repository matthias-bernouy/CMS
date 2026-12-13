import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import type { ScopedSourceCallOptions } from "./interfaces";

/** Capture request metadata before loading origin authority. Streams and cancellation retain their own identities. */
export function captureSourceCallOptions(value: ScopedSourceCallOptions) {
    if (
        !value ||
        Object.values(Object.getOwnPropertyDescriptors(value)).some((field) => !Object.hasOwn(field, "value")) ||
        Object.keys(value).some(
            (key) =>
                ![
                    "authority",
                    "bindingId",
                    "bindingTransport",
                    "binaryBody",
                    "idempotencyKey",
                    "requestContext",
                    "metadataOnly",
                    "signal",
                    "expectedTarget",
                ].includes(key),
        )
    ) {
        throw new TypeError("Invalid Source caller options");
    }
    const { binaryBody, signal, ...data } = value;
    if (
        binaryBody &&
        Object.values(Object.getOwnPropertyDescriptors(binaryBody)).some((field) => !("value" in field))
    ) {
        throw new TypeError("Accessor Source body metadata is forbidden");
    }
    return Object.freeze({
        ...(deepFreeze(
            parseStrictJson(
                canonicalizeIJson(
                    Object.fromEntries(Object.entries(data).filter(([, field]) => field !== undefined)),
                    16,
                ),
                64 * 1024,
                16,
            ),
        ) as Omit<ScopedSourceCallOptions, "binaryBody" | "signal">),
        ...(binaryBody ? { binaryBody: Object.freeze({ ...binaryBody }) } : {}),
        ...(signal ? { signal } : {}),
    });
}
