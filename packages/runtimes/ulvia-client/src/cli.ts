import { connectedClient } from "./connectionClient";
import { readFile } from "node:fs/promises";
import { UlviaClient } from "@bernouy/ulvia-client";
import { forgetConnection, saveConnection } from "./config";
import { executeCommand } from "./commands";
import { startBrowserConnection } from "./onboarding";

const help = `Ulvia HTTP client
Usage:
  ulvia-client connect <origin> --browser
  ulvia-client connect <origin> --token-stdin
  ulvia-client disconnect
  ulvia-client status
  ulvia-client contracts list [--cursor <cursor>]
  ulvia-client capabilities search [query] [--cursor <cursor>]
  ulvia-client capabilities describe <contract> <capability> [--full]
  ulvia-client docs search <query>
  ulvia-client docs read --input-file <file>
  ulvia-client call <contract> <capability> --input-file <file> [--idempotency-key <key>]
  ulvia-client download <contract> <capability> --input-file <file> --output <new-file>
  ulvia-client skill

Input files contain capability inputs, not transport envelopes. Output is JSON.
Browser connect opens a private token form. Stdin connect supports automation.
Disconnect removes local credentials.
Read SKILL.md in the installed package for agent workflows.`;

export type ClientCliOptions = Readonly<{
    configDirectory: string;
    stdin: () => Promise<string>;
    output: (text: string) => void;
    fetch?: typeof fetch;
    skillPath?: string;
    openBrowser?: (url: string) => Promise<boolean>;
    signal?: AbortSignal;
}>;
export async function runClientCli(args: readonly string[], options: ClientCliOptions): Promise<void> {
    if (!args.length || args[0] === "help" || args[0] === "--help") {
        options.output(help);
        return;
    }
    if (args[0] === "skill") {
        if (!options.skillPath) {
            throw new Error("Installed skill path is unavailable");
        }
        options.output(await readFile(options.skillPath, "utf8"));
        return;
    }
    if (args[0] === "disconnect") {
        if (args.length !== 1) {
            throw new Error("Usage: ulvia-client disconnect");
        }
        await forgetConnection(options.configDirectory);
        options.output(JSON.stringify({ disconnected: true }));
        return;
    }
    if (args[0] === "connect" && args.length === 3 && args[1] && args[2] === "--browser") {
        const session = await startBrowserConnection({
            origin: args[1],
            configDirectory: options.configDirectory,
            fetch: options.fetch,
            signal: options.signal,
        });
        try {
            options.output(JSON.stringify({ connectionUrl: session.url, expiresInSeconds: 300 }));
            const opened = (await options.openBrowser?.(session.url)) ?? false;
            if (!opened) {
                options.output(
                    JSON.stringify({ browserOpened: false, action: "Open the connection URL in your browser." }),
                );
            }
            const result = await session.completion;
            options.output(JSON.stringify(result));
            if (!result.connected) {
                throw new Error("Browser connection was not completed");
            }
        } finally {
            session.close();
        }
        return;
    }
    if (args[0] === "connect") {
        if (args.length !== 3 || !args[1] || args[2] !== "--token-stdin") {
            throw new Error("Usage: ulvia-client connect <origin> --browser | --token-stdin");
        }
        const token = (await options.stdin()).trim();
        const client = new UlviaClient({ origin: args[1], token: () => token, fetch: options.fetch });
        await client.discover({ limit: 1 });
        await saveConnection(options.configDirectory, args[1], token);
        options.output(JSON.stringify({ connected: true, origin: new URL(args[1]).origin }));
        return;
    }
    const client = await connectedClient(options.configDirectory, options.fetch);
    options.output(JSON.stringify(await executeCommand(client, args)));
}
