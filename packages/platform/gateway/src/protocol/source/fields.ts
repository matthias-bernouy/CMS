import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";

export const SOURCE_INVOCATION_PROTOCOL = "ulvia-source-invocation/v1";
export function snapshot(value: unknown) {
    return deepFreeze(parseStrictJson(canonicalizeIJson(value, 12), 8192, 12));
}
export function fields(value: unknown, required: readonly string[], optional: readonly string[] = []) {
    if (
        !value ||
        typeof value !== "object" ||
        Array.isArray(value) ||
        required.some((key) => !Object.hasOwn(value, key)) ||
        Object.keys(value).some((key) => !required.includes(key) && !optional.includes(key))
    ) {
        throw new TypeError("Invalid Source invocation fields");
    }
    return value as Record<string, unknown>;
}
export function text(value: unknown, pattern: RegExp): string {
    if (typeof value !== "string" || !pattern.test(value)) {
        throw new TypeError("Invalid Source invocation value");
    }
    return value;
}
export const identifier = (value: unknown) => text(value, /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u);
export const requestId = (value: unknown) => text(value, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u);
export const digest = (value: unknown) => text(value, /^sha256:[a-f0-9]{64}$/u);

export function seconds(value: unknown): number {
    if (!Number.isSafeInteger(value) || (value as number) < 0 || (value as number) > 8_640_000_000_000) {
        throw new TypeError("Invalid Source invocation time");
    }
    return value as number;
}
