import { createHash } from "node:crypto";
import { SchemaFile } from "./schemaFile";
import { UlviaClient } from "@bernouy/ulvia-client";
import { readConnection } from "./config";

export async function connectedClient(
    directory: string,
    fetch?: typeof globalThis.fetch,
    schemaCache = false,
): Promise<UlviaClient> {
    const saved = await readConnection(directory);
    const options = {
        origin: saved.origin,
        fetch,
        token: async () => {
            const current = await readConnection(directory);
            if (current.generation !== saved.generation || current.origin !== saved.origin) {
                throw new Error("The saved connection changed; start a new command");
            }
            return current.token;
        },
    };
    const client = new UlviaClient(options);
    if (!schemaCache) {
        return client;
    }
    const catalogue = await client.contracts({ limit: 1 });
    if (!/^sha256:[a-f0-9]{64}$/u.test(catalogue.catalogueDigest)) {
        throw new Error("Schema caching requires an exact catalogue fingerprint");
    }
    const credential = createHash("sha256").update(saved.token).digest("hex");
    return new UlviaClient({
        ...options,
        schemaStore: new SchemaFile(
            directory,
            JSON.stringify([saved.origin, credential, catalogue.catalogueDigest]),
            credential,
        ),
    });
}
