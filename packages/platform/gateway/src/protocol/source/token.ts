import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { canonicalizeIJson, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import type { SourceInvocationClaims } from "./interfaces";
import { SOURCE_INVOCATION_PROTOCOL, fields, text, seconds } from "./fields";
import { parseSourceInvocationClaims, sourceInvocationIsCurrent } from "./claims";

const DOMAIN = "ulvia-source-invocation-v1\0";
const MAX_BYTES = 8192;

export function sourceInvocationKeyId(secret: string): string {
    text(secret, /^[\x21-\x7e]{32,512}$/u);
    return createHash("sha256").update(`ulvia-source-invocation-key-v1\0${secret}`).digest("base64url").slice(0, 22);
}
export function signSourceInvocationToken(secret: string, value: SourceInvocationClaims): string {
    const header = encode({ protocol: SOURCE_INVOCATION_PROTOCOL, keyId: sourceInvocationKeyId(secret) });
    const payload = encode(parseSourceInvocationClaims(value));
    const signed = `${header}.${payload}`;
    const signature = createHmac("sha256", secret)
        .update(DOMAIN + signed)
        .digest("base64url");
    const token = `${signed}.${signature}`;
    if (token.length > MAX_BYTES) {
        throw new TypeError("Source invocation token exceeds its byte bound");
    }
    return token;
}
export function verifySourceInvocationToken(token: string, secret: string, nowSeconds: number): SourceInvocationClaims {
    seconds(nowSeconds);
    const [header, payload, signature] = parts(token);
    if (keyId(header) !== sourceInvocationKeyId(secret)) {
        throw new TypeError("Source invocation key mismatch");
    }
    const expected = createHmac("sha256", secret)
        .update(DOMAIN + `${header}.${payload}`)
        .digest();
    const received = decode(signature, 32);
    if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
        throw new TypeError("Invalid Source invocation signature");
    }
    const claims = parseSourceInvocationClaims(parseStrictJson(decode(payload, 6144), 6144, 12));
    if (!sourceInvocationIsCurrent(claims, nowSeconds)) {
        throw new TypeError("Expired Source invocation lease");
    }
    return claims;
}
/** Untrusted bounded key selector only. Verify the signature before using any claims. */
export function readSourceInvocationKeyId(token: string): string {
    return keyId(parts(token)[0]);
}
/** Internal outbound scope comparison only; this deliberately does not verify a signature. */
export function inspectSourceInvocationClaims(token: string): SourceInvocationClaims {
    const [header, payload] = parts(token);
    keyId(header);
    return parseSourceInvocationClaims(parseStrictJson(decode(payload, 6144), 6144, 12));
}
function keyId(value: string) {
    const header = fields(parseStrictJson(decode(value, 256), 256, 2), ["protocol", "keyId"]);
    if (header.protocol !== SOURCE_INVOCATION_PROTOCOL) {
        throw new TypeError("Invalid Source invocation header protocol");
    }
    return text(header.keyId, /^[A-Za-z0-9_-]{22}$/u);
}
function parts(value: string): [string, string, string] {
    if (typeof value !== "string" || value.length > MAX_BYTES || !/^[A-Za-z0-9._-]+$/u.test(value)) {
        throw new TypeError("Invalid Source invocation token encoding");
    }
    const result = value.split(".");
    if (result.length !== 3) {
        throw new TypeError("Invalid Source invocation token segments");
    }
    return result as [string, string, string];
}
function encode(value: unknown) {
    return Buffer.from(canonicalizeIJson(value), "utf8").toString("base64url");
}
function decode(value: string, maximum: number): Buffer {
    if (!value || value.length > Math.ceil((maximum * 4) / 3) || !/^[A-Za-z0-9_-]+$/u.test(value)) {
        throw new TypeError("Invalid Source invocation segment encoding");
    }
    const bytes = Buffer.from(value, "base64url");
    if (bytes.length > maximum || bytes.toString("base64url") !== value) {
        throw new TypeError("Noncanonical Source invocation encoding");
    }
    return bytes;
}
