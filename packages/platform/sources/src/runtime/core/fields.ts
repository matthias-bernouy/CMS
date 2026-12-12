import { canonicalizeIJson, parseStrictJson, deepFreeze } from "ulvia-sources/language/exports/protocol";
import { matchesStringFormat } from "ulvia-sources/language/exports/validation";

export { exactReference as sourceReference } from "ulvia-sources/core/admission/fields";
import { exactReference } from "ulvia-sources/core/admission/fields";

export function parseSourceReference(value: unknown) {
    return deepFreeze(exactReference(snapshot(value, 4096)));
}

export function snapshot(value: unknown, maximum = 512 * 1024): unknown {
    return deepFreeze(parseStrictJson(canonicalizeIJson(value, 32), maximum, 32));
}

export function record(value: unknown, keys?: readonly string[]): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new TypeError("Source state must contain an object");
    }
    if (keys && Object.keys(value).some((key) => !keys.includes(key))) {
        throw new TypeError("Source state contains an unsupported field");
    }
    return value as Record<string, unknown>;
}

export function text(value: unknown, maximum = 128): string {
    if (typeof value !== "string" || !value.length || value.length > maximum) {
        throw new TypeError("Invalid bounded Source state string");
    }
    return value;
}

export function identifier(value: unknown): string {
    const result = text(value);
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/u.test(result)) {
        throw new TypeError("Invalid opaque Source state identifier");
    }
    return result;
}

export function dateTime(value: unknown): string {
    const result = text(value, 64);
    if (!matchesStringFormat(result, "date-time")) {
        throw new TypeError("Invalid Source state date-time");
    }
    return result;
}

export function credentialReference(value: unknown): string {
    const result = text(value, 131);
    if (!/^\$\{[A-Z][A-Z0-9_]{0,127}\}$/u.test(result)) {
        throw new TypeError("Source credentials require exact secret-store references");
    }
    return result;
}

export function origin(value: unknown): string {
    const result = text(value, 2048);
    const url = new URL(result);
    if (!["https:", "http:"].includes(url.protocol) || url.origin !== result) {
        throw new TypeError("Source endpoint must be a canonical HTTP origin");
    }
    return result;
}
