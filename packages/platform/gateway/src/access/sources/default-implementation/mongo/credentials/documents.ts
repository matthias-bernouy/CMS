import type { EncryptedBlob } from "@bernouy/envelope-crypto";
import type { SourceCredentialState, SourceCredentialIdentity } from "../../../interfaces/credentials";
import {
    credentialRecordId,
    credentialSelector,
    credentialTime,
    sourceCredentialIdentity,
    SOURCE_CREDENTIAL_FORMAT,
    SOURCE_CREDENTIAL_BYTES,
} from "../../../core/credentials";
import { deepFreeze } from "@bernouy/ulvia-sources/language/protocol";

export interface CredentialDocument extends SourceCredentialState {
    _id: string;
    bytes: number;
    payload?: EncryptedBlob;
}
export interface CredentialHeader extends Omit<CredentialDocument, "payload"> {
    cipherBytes: number;
    ivBytes: number;
    payloadPresent: boolean;
}
export function credentialHeader(value: CredentialHeader, identity?: SourceCredentialIdentity): CredentialHeader {
    const parsed = sourceCredentialIdentity(value.identity);
    if (
        value._id !== credentialRecordId(parsed) ||
        value.format !== SOURCE_CREDENTIAL_FORMAT ||
        (identity && credentialRecordId(identity) !== value._id) ||
        !Number.isSafeInteger(value.revision) ||
        value.revision < 1 ||
        (value.status !== "active" && value.status !== "revoked") ||
        typeof value.fingerprint !== "string" ||
        !/^sha256:[a-f0-9]{64}$/u.test(value.fingerprint) ||
        !Number.isSafeInteger(value.bytes) ||
        (value.status === "active"
            ? value.bytes < 1 ||
              value.bytes > SOURCE_CREDENTIAL_BYTES ||
              value.cipherBytes !== value.bytes + 16 ||
              value.ivBytes !== 12 ||
              !value.payloadPresent
            : value.bytes !== 0 || value.payloadPresent || value.cipherBytes !== -1 || value.ivBytes !== -1)
    ) {
        throw new TypeError("Malformed native Source credential record");
    }
    credentialSelector(parsed.direction, value.keyId);
    if (parsed.direction === "return" && value.keyId !== value.fingerprint) {
        throw new TypeError("Native Source return credential selector disagrees with its checksum");
    }
    if (Date.parse(credentialTime(value.updatedAt)) < Date.parse(credentialTime(value.createdAt))) {
        throw new TypeError("Native Source credential clock moved backwards");
    }
    return deepFreeze({ ...value, identity: parsed });
}
export function credentialState(header: CredentialHeader): SourceCredentialState {
    const { _id: _key, bytes: _bytes, cipherBytes: _cipher, ivBytes: _iv, payloadPresent: _payload, ...state } = header;
    return deepFreeze(state);
}
export function credentialPin(header: CredentialHeader) {
    const { cipherBytes: _cipher, ivBytes: _iv, payloadPresent: _payload, ...pin } = header;
    return pin;
}
