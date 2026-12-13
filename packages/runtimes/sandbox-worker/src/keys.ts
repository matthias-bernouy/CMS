import { FieldCrypto, LocalKekRingProvider, encryptAesGcm, decryptAesGcm } from "@bernouy/envelope-crypto";
import { randomBytes } from "node:crypto";
import { z } from "@bernouy/ulvia-sdk";
import { privateFile } from "./configuration";
const schema = z.strictObject({
    format: z.literal("sandbox-worker-keys/v1"),
    activeKeyId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u),
    keys: z.record(z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u), z.string().length(44)),
    metadata: z.strictObject({ keyId: z.string().min(1).max(64), wrapped: z.string().min(1).max(16384) }),
});
export async function workerKeys(file: string, workerId: string) {
    const data = schema.parse(await (await privateFile(file, 32768)).json());
    if (Object.keys(data.keys).length < 1 || Object.keys(data.keys).length > 8) {
        throw new Error("Invalid worker key ring bound");
    }
    const entries = Object.entries(data.keys).map(([id, encoded]) => {
        const key = Buffer.from(encoded, "base64");
        if (key.length !== 32 || key.toString("base64") !== encoded) {
            throw new Error("Invalid worker key material");
        }
        return [id, key] as const;
    });
    const keys = new LocalKekRingProvider(data.activeKeyId, Object.fromEntries(entries));
    const metadataKey = await keys.unwrap(data.metadata.wrapped, data.metadata.keyId);
    const field = new FieldCrypto(
        `sandbox-worker:${workerId}`,
        {
            encrypt: async (_scope, plaintext) => encryptAesGcm(plaintext, metadataKey),
            decrypt: async (_scope, blob) => decryptAesGcm(blob, metadataKey).toString("utf8"),
        },
        randomBytes(32),
    );
    return {
        keys,
        field,
        clear() {
            metadataKey.fill(0);
        },
    };
}
