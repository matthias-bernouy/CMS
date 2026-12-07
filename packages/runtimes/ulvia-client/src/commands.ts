import { open, rm } from "node:fs/promises";
import type { UlviaClient } from "@bernouy/ulvia-client";

export async function executeCommand(client: UlviaClient, args: readonly string[]): Promise<unknown> {
    const [command, subcommand, target] = args;
    if (command === "status" && args.length === 1) {
        await client.discover({ limit: 1 });
        return { connected: true };
    }
    if (command === "contracts" && subcommand === "list") {
        if (args.length !== 2 && !(args.length === 4 && args[2] === "--cursor")) {
            throw new Error("Usage: contracts list [--cursor <cursor>]");
        }
        return client.contracts({ cursor: args[3] });
    }
    if (command === "capabilities" && subcommand === "search") {
        const remaining = args.slice(2);
        const query = remaining[0] && remaining[0] !== "--cursor" ? remaining.shift() : undefined;
        if (remaining.length && !(remaining.length === 2 && remaining[0] === "--cursor")) {
            throw new Error("Usage: capabilities search [query] [--cursor <cursor>]");
        }
        return client.search(query, { cursor: remaining[1] });
    }
    if (
        command === "capabilities" &&
        subcommand === "describe" &&
        (args.length === 4 || (args.length === 5 && args[4] === "--full")) &&
        target &&
        args[3]
    ) {
        return args[4] === "--full" ? client.describe(target, args[3]) : client.help(target, args[3]);
    }
    if (command === "docs" && subcommand === "search" && args.length === 3 && target) {
        return client.searchDocumentation({ query: target });
    }
    const flags = command === "docs" ? args.slice(2) : args.slice(3);
    const allowed = command === "download" ? ["--input-file", "--output"] : ["--input-file", "--idempotency-key"];
    const values: Record<string, string> = {};
    for (let index = 0; index < flags.length; index += 2) {
        const flag = flags[index]!;
        if (!allowed.includes(flag) || values[flag] !== undefined || !flags[index + 1]) {
            throw new Error("Invalid command options");
        }
        values[flag] = flags[index + 1]!;
    }
    if (!values["--input-file"]) {
        throw new Error("This command requires --input-file; see --help");
    }
    const bytes = await readInput(values["--input-file"]);
    const input = JSON.parse(bytes.toString("utf8")) as Record<string, unknown>;
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        throw new Error("Input must be a JSON object");
    }
    if (command === "docs" && subcommand === "read") {
        return client.readDocumentation(input);
    }
    if (command === "call" && subcommand && target) {
        return client.call(subcommand, target, input, { idempotencyKey: values["--idempotency-key"] });
    }
    if (command !== "download" || !subcommand || !target || !values["--output"]) {
        throw new Error("Unknown command; see --help");
    }
    const response = await client.download(await client.describe(subcommand, target), input);
    let output: Awaited<ReturnType<typeof open>> | undefined;
    let complete = false;
    const reader = response.body?.getReader();
    let size = 0;
    try {
        output = await open(values["--output"], "wx", 0o600);
        if (reader) {
            for (;;) {
                const part = await reader.read();
                if (part.done) {
                    break;
                }
                size += part.value.byteLength;
                if (size > 64 * 1024 * 1024) {
                    throw new Error("Download exceeds 64 MiB");
                }
                await output.writeFile(part.value);
            }
        }
        complete = true;
    } finally {
        try {
            try {
                await reader?.cancel();
            } catch {
                // An errored stream rejects cancellation; preserve the primary failure.
            } finally {
                reader?.releaseLock();
            }
        } finally {
            try {
                await output?.close();
            } finally {
                if (output && !complete) {
                    await rm(values["--output"], { force: true });
                }
            }
        }
    }
    return { path: values["--output"], bytes: size, contentType: response.headers.get("content-type") };
}

async function readInput(path: string): Promise<Buffer> {
    const handle = await open(path, "r");
    try {
        const maximum = 2 * 1024 * 1024;
        const stat = await handle.stat();
        if (!stat.isFile() || stat.size > maximum) {
            throw new Error("Input must be a bounded regular file");
        }
        const bytes = Buffer.alloc(maximum + 1);
        const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
        if (bytesRead > maximum) {
            throw new Error("Input file is too large");
        }
        return bytes.subarray(0, bytesRead);
    } finally {
        await handle.close();
    }
}
