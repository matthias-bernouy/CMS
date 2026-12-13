import type { Db } from "mongodb";
import { ReadConcern } from "mongodb";
import type { SecretCrypto } from "@bernouy/envelope-crypto";
import type {
    SourceCredentialStore,
    SourceCredentialIdentity,
    SourceCredentialDirection,
    SourceCredentialState,
} from "../../../interfaces/credentials";
import { fields, snapshot } from "cms-gateway/protocol/source/fields";
import { deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import {
    sourceCredentialIdentity,
    credentialRecordId,
    credentialSecret,
    credentialPlaintext,
    credentialTime,
    sourceCredentialFingerprint,
    sourceCredentialKeyId,
    credentialSelector,
    SOURCE_CREDENTIAL_FORMAT,
} from "../../../core/credentials";
import { credentialState, credentialPin } from "./documents";
import type { CredentialDocument } from "./documents";
import { readCredential, readCredentialHeader, credentialCryptoScope } from "./read";
import { credentialBodyPredicate } from "./projection";

/** Global native key index with tenant/Source/installation-bound encrypted values and immutable references. */
export class MongoSourceCredentialStore implements SourceCredentialStore {
    readonly #rows;
    readonly #crypto;
    readonly #clock;
    #initialized = false;
    constructor(db: Db, crypto: SecretCrypto, clock: () => string) {
        if (
            typeof crypto.encrypt !== "function" ||
            typeof crypto.decrypt !== "function" ||
            typeof clock !== "function"
        ) {
            throw new TypeError("Native Source credentials require explicit encryption and clock ports");
        }
        this.#crypto = Object.freeze({ encrypt: crypto.encrypt.bind(crypto), decrypt: crypto.decrypt.bind(crypto) });
        this.#clock = clock;
        this.#rows = db.collection<CredentialDocument>("cms_source_credentials", {
            readPreference: "primary",
            readConcern: new ReadConcern("majority"),
            writeConcern: { w: "majority", j: true },
        });
    }
    async init(): Promise<void> {
        await this.#rows.createIndex({ "identity.direction": 1, keyId: 1 }, { unique: true });
        await this.#rows.createIndex({ fingerprint: 1 }, { unique: true });
        this.#initialized = true;
    }
    async state(value: SourceCredentialIdentity) {
        const identity = sourceCredentialIdentity(value);
        const header = await readCredentialHeader(this.#rows, { _id: credentialRecordId(identity) }, identity);
        return header ? credentialState(header) : null;
    }
    async activeStateByKeyId(direction: SourceCredentialDirection, keyId: string) {
        const selected = credentialSelector(direction, keyId);
        const header = await readCredentialHeader(this.#rows, {
            "identity.direction": selected.direction,
            keyId: selected.keyId,
        });
        return header?.status === "active"
            ? deepFreeze({ ...credentialState(header), status: "active" as const })
            : null;
    }
    async read(value: SourceCredentialIdentity) {
        const identity = sourceCredentialIdentity(value);
        return (
            (await readCredential(this.#rows, this.#crypto, { _id: credentialRecordId(identity) }, identity))
                ?.material ?? null
        );
    }
    async findByKeyId(direction: SourceCredentialDirection, keyId: string) {
        const selected = credentialSelector(direction, keyId);
        return (
            (
                await readCredential(this.#rows, this.#crypto, {
                    "identity.direction": selected.direction,
                    keyId: selected.keyId,
                })
            )?.material ?? null
        );
    }
    async create(value: Readonly<{ identity: SourceCredentialIdentity; secret: string }>) {
        const row = fields(snapshot(value), ["identity", "secret"]);
        const identity = sourceCredentialIdentity(row.identity);
        const secret = credentialSecret(row.secret);
        if (!this.#initialized) {
            throw new Error("Native Source credential indexes must be initialized before creation");
        }
        const _id = credentialRecordId(identity);
        const previous = await readCredential(this.#rows, this.#crypto, { _id }, identity);
        if (previous) {
            return existing(previous, secret);
        }
        const now = credentialTime(this.#clock());
        const raw = credentialPlaintext(identity, secret);
        const encrypted = await this.#crypto.encrypt(credentialCryptoScope(_id), raw);
        const payload = { ciphertext: Buffer.from(encrypted.ciphertext), iv: Buffer.from(encrypted.iv) };
        if (payload.iv.byteLength !== 12 || payload.ciphertext.byteLength !== Buffer.byteLength(raw) + 16) {
            throw new TypeError("Invalid native Source credential encrypted envelope");
        }
        const state = deepFreeze({
            format: SOURCE_CREDENTIAL_FORMAT,
            identity,
            revision: 1,
            status: "active" as const,
            keyId: sourceCredentialKeyId(identity.direction, secret),
            fingerprint: sourceCredentialFingerprint(secret),
            createdAt: now,
            updatedAt: now,
        } satisfies SourceCredentialState);
        try {
            await this.#rows.insertOne({ ...state, _id, bytes: Buffer.byteLength(raw), payload });
        } catch (error) {
            if ((error as { code?: number }).code !== 11000) {
                throw error;
            }
            const winner = await readCredential(this.#rows, this.#crypto, { _id }, identity);
            if (winner) {
                return existing(winner, secret);
            }
            throw new Error("Native Source credential value is already owned by another identity");
        }
        return state;
    }
    async revoke(value: SourceCredentialIdentity, expectedRevision: number) {
        const identity = sourceCredentialIdentity(value);
        if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) {
            throw new TypeError("Invalid native Source credential revision");
        }
        const previous = await readCredential(
            this.#rows,
            this.#crypto,
            { _id: credentialRecordId(identity) },
            identity,
        );
        if (!previous) {
            throw new Error("Native Source credential is unavailable");
        }
        const { header } = previous;
        if (
            header.status === "revoked" &&
            (header.revision === expectedRevision || header.revision === expectedRevision + 1)
        ) {
            return credentialState(header);
        }
        const now = credentialTime(this.#clock());
        if (
            header.revision !== expectedRevision ||
            header.revision === Number.MAX_SAFE_INTEGER ||
            Date.parse(now) < Date.parse(header.updatedAt)
        ) {
            throw new Error("Native Source credential revision or clock changed");
        }
        const state = deepFreeze({
            ...credentialState(header),
            status: "revoked" as const,
            revision: header.revision + 1,
            updatedAt: now,
        });
        const document: CredentialDocument = { ...state, _id: header._id, bytes: 0 };
        const result = await this.#rows.replaceOne(
            { ...credentialPin(header), $expr: credentialBodyPredicate(header.bytes) },
            document,
        );
        if (result.matchedCount !== 1) {
            throw new Error("Native Source credential revision changed");
        }
        return state;
    }
}
function existing(value: NonNullable<Awaited<ReturnType<typeof readCredential>>>, secret: string) {
    if (!value.material || value.material.secret !== secret) {
        throw new Error("Native Source credential references are immutable and revoked references cannot reactivate");
    }
    return credentialState(value.header);
}
