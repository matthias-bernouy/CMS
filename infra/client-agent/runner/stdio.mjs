import { createInterface } from "node:readline";
import { readFile } from "node:fs/promises";
import { searchCatalogue } from "@bernouy/cms-gateway/client";
import { environment } from "./sandbox/environment.mjs";
const config = JSON.parse(await readFile(process.argv[2], "utf8"));
const { executeTool, execute } = environment(config);
let catalogue;
async function allTools() {
    if (!catalogue) {
        catalogue = [];
        let cursor;
        do {
            const page = (await rpc({ id: 1, method: "tools/list", params: cursor ? { cursor } : {} })).result;
            catalogue.push(...page.tools);
            cursor = page.nextCursor;
        } while (cursor);
    }
    return catalogue;
}
const searchTool = {
    name: "search",
    description:
        "Discover Ulvia MCP capabilities by a short query. Pass name to retrieve one exact original tool schema before calling it in execute.",
    inputSchema: {
        type: "object",
        properties: {
            query: { type: "string", maxLength: 200 },
            name: { type: "string" },
            offset: { type: "integer", minimum: 0, maximum: 4096 },
        },
        additionalProperties: false,
    },
};
const codeTool = {
    name: "execute",
    description:
        "Execute JavaScript in the isolated container. Use await mcp.call(toolName, arguments) with original MCP arguments (usually {input:{...}}). Results are ordinary MCP envelopes; check isError and structuredContent. Use console.log for focused outputs. Node standard libraries are available in this container.",
    inputSchema: {
        type: "object",
        properties: { code: { type: "string" }, timeoutMs: { type: "integer", minimum: 1, maximum: 60000 } },
        required: ["code"],
        additionalProperties: false,
    },
};
async function search(input) {
    const tools = await allTools();
    const ranked = searchCatalogue(
        tools,
        input.query,
        (tool) => tool.name + " " + tool.description.split("\n\nRelated documentation:")[0],
        (tool) => [tool.name, tool._meta?.["io.ulvia/contract"] ?? "", tool._meta?.["io.ulvia/capability"] ?? ""],
    );
    const offset = input.offset ?? 0;
    const exact = input.name ? tools.find((tool) => tool.name === input.name) : null;
    const result = input.name
        ? exact && {
              name: exact.name,
              description: exact.description,
              inputSchema: exact.inputSchema,
              annotations: exact.annotations,
          }
        : {
              items: ranked.slice(offset, offset + 5).map((tool) => ({
                  name: tool.name,
                  description: tool.description.slice(0, 180),
                  identity: tool._meta?.["io.ulvia/capability"],
              })),
              nextOffset: offset + 5 < ranked.length ? offset + 5 : null,
          };
    return { content: [{ type: "text", text: JSON.stringify(result ?? null) }] };
}
async function rpc(message) {
    const response = await fetch(`http://${config.ip}:19000/bench/mcp`, {
        method: "POST",
        headers: { authorization: `Bearer ${config.token}`, "content-type": "application/json" },
        body: JSON.stringify(message),
        signal: AbortSignal.timeout(90000),
    });
    if (!response.ok) {
        throw new Error(`MCP transport failed (${response.status})`);
    }
    return response.json();
}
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
                serverInfo: { name: "ulvia-agent-benchmark", version: "1.0.0" },
                instructions:
                    "Use selected-release documentation for unfamiliar Ulvia work. Preserve revisions and verify results. environment_execute runs in an isolated container.",
            };
        } else if (message.method === "tools/list") {
            if (config.variant === "mcp-code") {
                result = { tools: [searchTool, codeTool] };
            } else if (config.variant === "sdk") {
                result = { tools: [executeTool] };
            } else {
                result = { tools: [...(await allTools()), executeTool] };
            }
        } else if (config.variant === "mcp-code" && message.method === "tools/call") {
            if (params.name === "search") {
                result = await search(params.arguments ?? {});
            } else if (params.name === "execute") {
                result = await execute(params.arguments ?? {}, params.arguments?.code);
            } else {
                throw new Error("Code Mode exposes only search and execute");
            }
        } else if (message.method === "tools/call" && params.name === executeTool.name) {
            result = await execute(params.arguments ?? {});
        } else if (config.variant !== "sdk" && message.method === "tools/call") {
            const forwarded = await rpc(message);
            process.stdout.write(JSON.stringify(forwarded) + "\n");
            continue;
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
