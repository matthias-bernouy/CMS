#!/usr/bin/env node
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { UlviaClientError } from "@bernouy/ulvia-client";
import { runClientCli } from "./cli";
import { openConnectionBrowser } from "./onboarding/browser";

try {
    await runClientCli(process.argv.slice(2), {
        configDirectory: resolve(process.env.ULVIA_CLIENT_CONFIG_DIR || join(homedir(), ".config", "ulvia-client")),
        skillPath: process.env.ULVIA_CLIENT_SKILL_PATH || fileURLToPath(new URL("../SKILL.md", import.meta.url)),
        openBrowser: openConnectionBrowser,
        stdin: async () => {
            const chunks: Buffer[] = [];
            let size = 0;
            for await (const chunk of process.stdin) {
                const bytes = Buffer.from(chunk);
                size += bytes.byteLength;
                if (size > 256) {
                    throw new Error("PAT input is too large");
                }
                chunks.push(bytes);
            }
            return Buffer.concat(chunks).toString("utf8");
        },
        output: (text) => {
            process.stdout.write(`${text}\n`);
        },
    });
} catch (error) {
    process.stderr.write(
        JSON.stringify({
            error:
                error instanceof UlviaClientError
                    ? {
                          code: error.code,
                          status: error.status,
                          requestId: error.requestId,
                          retryable: error.retryable,
                      }
                    : { code: "client_error", message: error instanceof Error ? error.message : "Client failed" },
        }) + "\n",
    );
    process.exitCode = 1;
}
