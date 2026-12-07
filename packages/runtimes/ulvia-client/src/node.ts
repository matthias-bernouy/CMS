import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { UlviaClient } from "@bernouy/ulvia-client";
import { connectedClient } from "./connectionClient";

/** Node composition root for the same private connection used by the CLI. */
export function connect(options: { configDirectory?: string; schemaCache?: boolean } = {}): Promise<UlviaClient> {
    return connectedClient(
        resolve(
            options.configDirectory ??
                process.env.ULVIA_CLIENT_CONFIG_DIR ??
                join(homedir(), ".config", "ulvia-client"),
        ),
        undefined,
        options.schemaCache ?? false,
    );
}
