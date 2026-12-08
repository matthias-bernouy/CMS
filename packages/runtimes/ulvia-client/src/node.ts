import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { UlviaClient } from "@bernouy/ulvia-client";
import { clientOrigin } from "@bernouy/ulvia-client";
import { readConnection } from "./config";
import { startBrowserConnection } from "./onboarding";
import { openConnectionBrowser } from "./onboarding/browser";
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

export type BrowserConnection = Readonly<{
    connectionUrl: string;
    configDirectory: string;
    browserOpened: boolean;
    completion: Promise<
        Readonly<{
            connected: boolean;
            origin: string;
            reason?: "cancelled" | "expired" | "attempt_limit" | "closed";
        }>
    >;
    close: () => void;
}>;

/** Open the SDK-owned local sign-in/PAT form; return no credentials to the caller. */
export async function connectForm(options: {
    origin: string;
    configDirectory?: string;
    signal?: AbortSignal;
    fetch?: typeof globalThis.fetch;
    openBrowser?: (url: string) => Promise<boolean>;
}): Promise<BrowserConnection> {
    const origin = clientOrigin(options.origin);
    let directory = options.configDirectory;
    if (!directory) {
        const base = resolve(process.env.ULVIA_CLIENT_CONFIG_DIR ?? join(homedir(), ".config", "ulvia-client"));
        let savedOrigin: string | undefined;
        try {
            savedOrigin = (await readConnection(base)).origin;
        } catch (error) {
            if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) {
                throw error;
            }
        }
        directory = savedOrigin === origin ? base : join(base, "sites", encodeURIComponent(origin));
    }
    directory = resolve(directory);
    const session = await startBrowserConnection({ ...options, origin, configDirectory: directory });
    try {
        const browserOpened = await (options.openBrowser ?? openConnectionBrowser)(session.url);
        return {
            connectionUrl: session.url,
            configDirectory: directory,
            browserOpened,
            completion: session.completion,
            close: session.close,
        };
    } catch (error) {
        session.close();
        throw error;
    }
}
