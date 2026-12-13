import type { Collection, Filter } from "mongodb";
import type { SecretCrypto } from "@bernouy/envelope-crypto";
import { asBuffer } from "@bernouy/envelope-crypto";
import type { SourceCredentialIdentity } from "../../../interfaces/credentials";
import { credentialHeader, credentialPin, credentialState } from "./documents";
import type { CredentialDocument, CredentialHeader } from "./documents";
import { credentialHeaderProjection, credentialBodyPredicate } from "./projection";
import {
    credentialPlaintextSecret,
    sourceCredentialFingerprint,
    sourceCredentialKeyId,
} from "../../../core/credentials";
import { deepFreeze, canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";

export const credentialCryptoScope = (id: string) => `ulvia-source-credential-crypto/v1/${id}`;

export async function readCredentialHeader(
    rows: Collection<CredentialDocument>,
    query: Filter<CredentialDocument>,
    identity?: SourceCredentialIdentity,
) {
    const values = await rows
        .aggregate<CredentialHeader>([{ $match: query }, { $limit: 2 }, { $project: credentialHeaderProjection }], {
            maxTimeMS: 2000,
        })
        .toArray();
    if (values.length > 1) {
        throw new Error("Native Source credential selector is ambiguous");
    }
    return values[0] ? credentialHeader(values[0], identity) : null;
}
export async function readCredential(
    rows: Collection<CredentialDocument>,
    crypto: SecretCrypto,
    query: Filter<CredentialDocument>,
    identity?: SourceCredentialIdentity,
) {
    for (let attempt = 0; attempt < 3; attempt++) {
        const header = await readCredentialHeader(rows, query, identity);
        if (!header || header.status === "revoked") {
            return header ? { header, material: null } : null;
        }
        const body = await rows.findOne(
            { ...credentialPin(header), $expr: credentialBodyPredicate(header.bytes) },
            {
                projection: { _id: 0, "payload.ciphertext": 1, "payload.iv": 1 },
                maxTimeMS: 2000,
            },
        );
        if (!body) {
            continue;
        }
        const raw = await crypto.decrypt(credentialCryptoScope(header._id), {
            ciphertext: asBuffer(body.payload!.ciphertext),
            iv: asBuffer(body.payload!.iv),
        });
        if (Buffer.byteLength(raw) !== header.bytes) {
            throw new TypeError("Invalid native Source credential plaintext size");
        }
        const secret = credentialPlaintextSecret(raw, header.identity);
        if (
            sourceCredentialFingerprint(secret) !== header.fingerprint ||
            sourceCredentialKeyId(header.identity.direction, secret) !== header.keyId
        ) {
            throw new TypeError("Native Source credential checksums disagree with its ciphertext");
        }
        const current = await readCredentialHeader(rows, query, identity);
        if (!current || canonicalizeIJson(current) !== canonicalizeIJson(header)) {
            continue;
        }
        return { header, material: deepFreeze({ ...credentialState(header), status: "active" as const, secret }) };
    }
    throw new Error("Native Source credential changed during bounded reads");
}
