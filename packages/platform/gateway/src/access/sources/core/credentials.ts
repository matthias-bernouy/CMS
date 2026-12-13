import { createHash } from "node:crypto";
import { parseSourceInstallationReference } from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import { fields, snapshot, text } from "cms-gateway/protocol/source/fields";
import { sourceInvocationKeyId } from "cms-gateway/protocol/source/token";
import type { SourceCredentialIdentity, SourceCredentialDirection } from "../interfaces/credentials";

export const SOURCE_CREDENTIAL_FORMAT = "ulvia-source-credential/v1";
export const SOURCE_CREDENTIAL_BYTES = 4096;
export function sourceCredentialIdentity(value: unknown): SourceCredentialIdentity {
    const row = fields(snapshot(value), [
        "instanceId",
        "siteId",
        "sourceId",
        "installationId",
        "direction",
        "credentialRef",
    ]);
    const { direction, credentialRef, ...reference } = row;
    return deepFreeze({
        ...parseSourceInstallationReference(reference),
        direction: credentialDirection(direction),
        credentialRef: text(credentialRef, /^\$\{[A-Z][A-Z0-9_]{0,127}\}$/u),
    });
}
function credentialDirection(value: unknown): SourceCredentialDirection {
    if (value !== "forward" && value !== "return") {
        throw new TypeError("Invalid native Source credential direction");
    }
    return value;
}
export function credentialSecret(value: unknown): string {
    return text(value, /^[\x21-\x7e]{32,512}$/u);
}
/** Matches native Source actor fingerprints; never accept this checksum as a bearer token. */
export function sourceCredentialFingerprint(secret: string): string {
    return `sha256:${createHash("sha256").update(credentialSecret(secret)).digest("hex")}`;
}
export function sourceCredentialKeyId(direction: SourceCredentialDirection, secret: string): string {
    return credentialDirection(direction) === "forward"
        ? sourceInvocationKeyId(credentialSecret(secret))
        : sourceCredentialFingerprint(secret);
}
export function credentialSelector(direction: SourceCredentialDirection, keyId: string) {
    const selected = credentialDirection(direction);
    return Object.freeze({
        direction: selected,
        keyId: text(keyId, selected === "forward" ? /^[A-Za-z0-9_-]{22}$/u : /^sha256:[a-f0-9]{64}$/u),
    });
}
export function credentialRecordId(identity: SourceCredentialIdentity): string {
    return createHash("sha256")
        .update("ulvia-source-credential-record/v1\0")
        .update(canonicalizeIJson(identity))
        .digest("hex");
}
export function credentialPlaintext(identity: SourceCredentialIdentity, secret: string): string {
    return canonicalizeIJson({ format: SOURCE_CREDENTIAL_FORMAT, identity, secret: credentialSecret(secret) });
}
export function credentialPlaintextSecret(raw: string, identity: SourceCredentialIdentity): string {
    const row = fields(parseStrictJson(raw, SOURCE_CREDENTIAL_BYTES, 8), ["format", "identity", "secret"]);
    if (
        row.format !== SOURCE_CREDENTIAL_FORMAT ||
        canonicalizeIJson(row) !== raw ||
        canonicalizeIJson(sourceCredentialIdentity(row.identity)) !== canonicalizeIJson(identity)
    ) {
        throw new TypeError("Native Source credential ciphertext belongs to another identity");
    }
    return credentialSecret(row.secret);
}
export function credentialTime(value: unknown): string {
    const valueString = text(value, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/u);
    if (
        !Number.isFinite(Date.parse(valueString)) ||
        new Date(valueString).toISOString() !== valueString.replace(/Z$/u, valueString.includes(".") ? "Z" : ".000Z")
    ) {
        throw new TypeError("Invalid Source credential timestamp");
    }
    return valueString;
}
