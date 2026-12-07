import { createInterface } from "node:readline";
import { readFile } from "node:fs/promises";
import { environment } from "./sandbox/environment.mjs";
const config = JSON.parse(await readFile(process.argv[2], "utf8"));
if (config.variant !== "sdk") {
    throw new Error("This checkout supports native SDK trials only; historical results remain readable.");
}
const { executeTool, execute } = environment(config);
// Codex's benchmark tool transport grants only an isolated shell, never Ulvia capabilities.
for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    let message;
    try {
        message = JSON.parse(line);
        const params = message.params ?? {};
        let result;
        if (message.method === "initialize") {
            result = {
                protocolVersion: "2025-11-25",
                capabilities: { tools: {} },
                serverInfo: { name: "benchmark-environment", version: "1.0.0" },
                instructions:
                    "environment_execute runs in an isolated container. Read the installed Ulvia SDK skill before site operations.",
            };
        } else if (message.method === "tools/list") {
            result = { tools: [executeTool] };
        } else if (message.method === "tools/call" && params.name === executeTool.name) {
            result = await execute(params.arguments ?? {});
        } else if (message.id === undefined) {
            continue;
        } else if (message.method === "ping") {
            result = {};
        } else {
            throw new Error("Unsupported method");
        }
        if (message.id !== undefined) {
            process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }) + "\n");
        }
    } catch (error) {
        if (message?.id !== undefined) {
            process.stdout.write(
                JSON.stringify({ jsonrpc: "2.0", id: message.id, error: { code: -32603, message: String(error) } }) +
                    "\n",
            );
        }
    }
}
