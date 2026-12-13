import type { EncryptedBlob } from "@bernouy/envelope-crypto";
import { createHash } from "node:crypto";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { SourceReturnConnectionOwner } from "../interfaces";
import { MAX_SOURCE_RETURN_BYTES, parseReturnConnection, returnConnectionKey } from "../records";

export const RETURN_DOCUMENT_FORMAT = "ulvia-source-return-record/v1";
export interface ReturnDocument {
    _id: string;
    format: typeof RETURN_DOCUMENT_FORMAT;
    scope: string;
    key: string;
    revision: number;
    valueHash: string;
    bytes: number;
    payload: EncryptedBlob;
}
export type ReturnHeader = Omit<ReturnDocument, "payload"> & { cipherBytes: number; ivBytes: number };
export const returnValueHash = (raw: string) =>
    "sha256:" + createHash("sha256").update("ulvia-source-return-value/v1\0").update(raw).digest("hex");
export const returnOwnerDigest = (owner: SourceReturnConnectionOwner) =>
    "sha256:" +
    createHash("sha256")
        .update("ulvia-source-return-owner/v1\0")
        .update(canonicalizeIJson({ ...owner, source: owner.source.sourceId }))
        .digest("hex");
export function returnStorageKey(value: string) {
    if (typeof value !== "string" || !/^SOURCE_RETURN_V1_[a-f0-9]{64}$/u.test(value)) {
        throw new TypeError("Invalid native Source return storage key");
    }
    return value;
}
export function validateReturnValue(
    raw: string,
    key: string,
    owner: SourceReturnConnectionOwner,
    privateHttp: boolean,
) {
    const state = parseReturnConnection(raw, owner, privateHttp);
    if (returnConnectionKey(owner, state.installationId) !== key) {
        throw new TypeError("Native return ciphertext belongs to another installation key");
    }
}
export function validateReturnHeader(row: ReturnHeader, id: string, scope: string, key: string) {
    if (
        row._id !== id ||
        row.format !== RETURN_DOCUMENT_FORMAT ||
        row.scope !== scope ||
        row.key !== key ||
        !Number.isSafeInteger(row.revision) ||
        row.revision < 1 ||
        typeof row.valueHash !== "string" ||
        !/^sha256:[a-f0-9]{64}$/u.test(row.valueHash) ||
        !Number.isSafeInteger(row.bytes) ||
        row.bytes < 1 ||
        row.bytes > MAX_SOURCE_RETURN_BYTES ||
        row.cipherBytes !== row.bytes + 16 ||
        row.ivBytes !== 12
    ) {
        throw new TypeError("Malformed native Source return encryption metadata");
    }
    return row;
}
