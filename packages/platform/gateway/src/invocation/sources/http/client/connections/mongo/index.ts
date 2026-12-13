import type { Db } from "mongodb";
import type { SecretCrypto } from "@bernouy/envelope-crypto";
import { asBuffer } from "@bernouy/envelope-crypto";
import type { SourceReturnConnectionOwner, SourceReturnConnectionStorage } from "../interfaces";
import { returnConnectionOwner } from "../records";
import {
    RETURN_DOCUMENT_FORMAT,
    returnOwnerDigest,
    returnValueHash,
    returnStorageKey,
    validateReturnValue,
    validateReturnHeader,
} from "./documents";
import type { ReturnDocument, ReturnHeader } from "./documents";
import { returnHeaderProjection, returnBodyPredicate } from "./projection";

/** Encrypted CAS records use a separate native collection and fixed owner realm; no predecessor reads. */
export class MongoSourceReturnConnectionStorage implements SourceReturnConnectionStorage {
    private readonly records;
    private readonly owner;
    private readonly scope;
    private readonly crypto;
    constructor(
        db: Db,
        crypto: SecretCrypto,
        owner: SourceReturnConnectionOwner,
        private readonly allowPrivateHttp = false,
    ) {
        this.owner = returnConnectionOwner(owner);
        this.scope = returnOwnerDigest(this.owner);
        if (
            typeof crypto.encrypt !== "function" ||
            typeof crypto.decrypt !== "function" ||
            typeof allowPrivateHttp !== "boolean"
        ) {
            throw new TypeError("Native Source return storage requires scoped encryption");
        }
        this.crypto = Object.freeze({ encrypt: crypto.encrypt.bind(crypto), decrypt: crypto.decrypt.bind(crypto) });
        this.records = db.collection<ReturnDocument>("cms_source_return_connections");
    }
    private id(key: string) {
        return `${this.scope}\0${returnStorageKey(key)}`;
    }
    private cryptoScope(key: string) {
        return `ulvia-source-return-crypto/v1/${this.scope}/${key}`;
    }
    private async header(key: string) {
        const id = this.id(key);
        const rows = await this.records
            .aggregate<ReturnHeader>([{ $match: { _id: id } }, { $project: returnHeaderProjection }], {
                maxTimeMS: 2000,
            })
            .toArray();
        return rows[0] ? validateReturnHeader(rows[0], id, this.scope, key) : null;
    }
    private async read(key: string) {
        for (let attempt = 0; attempt < 3; attempt++) {
            const header = await this.header(key);
            if (!header) {
                return null;
            }
            const { cipherBytes: _, ivBytes: _iv, ...pin } = header;
            const body = await this.records.findOne(
                { ...pin, $expr: returnBodyPredicate(header.bytes) },
                { projection: { _id: 0, "payload.ciphertext": 1, "payload.iv": 1 }, maxTimeMS: 2000 },
            );
            if (!body) {
                continue;
            }
            const raw = await this.crypto.decrypt(this.cryptoScope(key), {
                ciphertext: asBuffer(body.payload.ciphertext),
                iv: asBuffer(body.payload.iv),
            });
            if (Buffer.byteLength(raw) !== header.bytes || returnValueHash(raw) !== header.valueHash) {
                throw new TypeError("Native return plaintext disagrees with its encrypted record");
            }
            validateReturnValue(raw, key, this.owner, this.allowPrivateHttp);
            return { raw, header };
        }
        throw new Error("Native Source return state changed during bounded reads");
    }
    async get(key: string): Promise<string | null> {
        return (await this.read(key))?.raw ?? null;
    }
    async compareAndSet(key: string, expected: string | null, raw: string): Promise<boolean> {
        returnStorageKey(key);
        validateReturnValue(raw, key, this.owner, this.allowPrivateHttp);
        if (expected !== null) {
            validateReturnValue(expected, key, this.owner, this.allowPrivateHttp);
        }
        const previous = await this.read(key);
        if ((previous?.raw ?? null) !== expected) {
            return false;
        }
        if (previous?.header.revision === Number.MAX_SAFE_INTEGER) {
            throw new Error("Native Source return revision is exhausted");
        }
        const encrypted = await this.crypto.encrypt(this.cryptoScope(key), raw);
        const payload = { ciphertext: Buffer.from(encrypted.ciphertext), iv: Buffer.from(encrypted.iv) };
        if (payload.iv.byteLength !== 12 || payload.ciphertext.byteLength !== Buffer.byteLength(raw) + 16) {
            throw new TypeError("Invalid native Source return encrypted envelope");
        }
        const document: ReturnDocument = {
            _id: this.id(key),
            format: RETURN_DOCUMENT_FORMAT,
            scope: this.scope,
            key,
            revision: (previous?.header.revision ?? 0) + 1,
            valueHash: returnValueHash(raw),
            bytes: Buffer.byteLength(raw),
            payload,
        };
        if (expected === null) {
            try {
                await this.records.insertOne(document, { writeConcern: { w: "majority", j: true } });
                return true;
            } catch (error) {
                if ((error as { code?: number }).code === 11000) {
                    return false;
                }
                throw error;
            }
        }
        const { cipherBytes: _, ivBytes: _iv, ...pin } = previous!.header;
        return (
            (
                await this.records.replaceOne(
                    { ...pin, $expr: returnBodyPredicate(previous!.header.bytes) },
                    document,
                    { writeConcern: { w: "majority", j: true } },
                )
            ).matchedCount === 1
        );
    }
}
