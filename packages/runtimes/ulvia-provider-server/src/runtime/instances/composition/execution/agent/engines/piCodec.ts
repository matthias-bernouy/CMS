import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { gzip, createGunzip } from "node:zlib";
import { z } from "@bernouy/ulvia-sdk";
import type { Db } from "mongodb";
import type { FieldCrypto } from "@bernouy/envelope-crypto";
import { PrivateRecords } from "../../stores/private";
import type { PrivatePayloadCodec } from "../../stores/private";
import type { PiState } from "./pi/state";

const compress = promisify(gzip);
const maximumDecodedBytes = 32 * 1024 ** 2;
const envelope = z.strictObject({
    format: z.literal("ulvia-pi-payload/v1"),
    encoding: z.literal("gzip+base64"),
    decodedBytes: z.int().min(1).max(maximumDecodedBytes),
    digest: z.string().regex(/^[a-f0-9]{64}$/u),
    data: z.string().max(4 * 1024 ** 2),
});
const digest = (value: Uint8Array) => createHash("sha256").update(value).digest("hex");

/** Lossless storage encoding; decoded session fields, bindings and CAS revisions remain unchanged. */
export const piPayloadCodec: PrivatePayloadCodec = {
    async pack(text) {
        const raw = Buffer.from(text);
        if (raw.byteLength > maximumDecodedBytes) {
            throw new Error("Pi journal decoded retention limit exceeded");
        }
        return JSON.stringify({
            format: "ulvia-pi-payload/v1",
            encoding: "gzip+base64",
            decodedBytes: raw.byteLength,
            digest: digest(raw),
            data: (await compress(raw, { level: 3 })).toString("base64"),
        });
    },
    async unpack(text) {
        const encoded = JSON.parse(text);
        // The current baseline's original bound envelope remains an exact supported encoding.
        // Malformed compressed envelopes never fall back to this branch or repair a session.
        if (
            encoded &&
            typeof encoded === "object" &&
            Object.keys(encoded).length === 2 &&
            Object.hasOwn(encoded, "binding") &&
            Object.hasOwn(encoded, "value")
        ) {
            if (Buffer.byteLength(text) > 4 * 1024 ** 2) {
                throw new Error("Uncompressed Pi journal exceeds its encoding bound");
            }
            return text;
        }
        const payload = envelope.parse(encoded);
        const compressed = Buffer.from(payload.data, "base64");
        if (compressed.toString("base64") !== payload.data) {
            throw new Error("Invalid Pi journal base64");
        }
        const decoder = createGunzip();
        const chunks: Buffer[] = [];
        let size = 0;
        try {
            decoder.end(compressed);
            for await (const part of decoder) {
                const chunk = Buffer.from(part);
                size += chunk.byteLength;
                if (size > payload.decodedBytes) {
                    throw new Error("Pi journal decompression bound exceeded");
                }
                chunks.push(chunk);
            }
        } finally {
            decoder.destroy();
        }
        const raw = Buffer.concat(chunks, size);
        if (size !== payload.decodedBytes || digest(raw) !== payload.digest) {
            throw new Error("Pi journal integrity mismatch");
        }
        return raw.toString("utf8");
    },
};

export function piJournalRecords(db: Db, instanceId: string, fields: FieldCrypto) {
    return new PrivateRecords<PiState>(
        db,
        "agent_pi_sessions",
        instanceId,
        fields,
        4 * 1024 ** 2,
        null,
        null,
        null,
        piPayloadCodec,
    );
}
