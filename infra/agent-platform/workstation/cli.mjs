#!/usr/local/bin/bun
import { connect } from "node:net";
const commands = {
    search: "search",
    discover: "discover",
    contracts: "contracts",
    describe: "describe",
    help: "help",
    call: "call",
    "docs-search": "searchDocumentation",
    "docs-read": "readDocumentation",
};
const [command, ...argv] = process.argv.slice(2);
if (!commands[command] || argv.includes("--help")) {
    process.stdout.write(
        "Ulvia SDK CLI\nsearch <query> [options-json]\ncontracts [input-json]\ndiscover <input-json>\ndescribe|help <contract> <capability>\ncall <contract> <capability> <input-json|@file> [options-json]\ndocs-search|docs-read <input-json>\nOnly the current agent execution can use this SDK channel.\n",
    );
    process.exit(command && !commands[command] ? 2 : 0);
}
const executionId = process.env.ULVIA_EXECUTION_ID;
if (!executionId) {
    throw new Error("Ulvia SDK is available only inside a current agent execution");
}
const json = async (value, fallback = {}) => {
    if (value === undefined) {
        return fallback;
    }
    const text = value.startsWith("@") ? await Bun.file(value.slice(1)).text() : value;
    if (Buffer.byteLength(text) > 65536) {
        throw new Error("CLI input exceeds 64 KiB");
    }
    return JSON.parse(text);
};
const args =
    command === "search"
        ? [argv[0] ?? "", await json(argv[1])]
        : command === "describe" || command === "help"
          ? argv.slice(0, 2)
          : command === "call"
            ? [argv[0], argv[1], await json(argv[2]), await json(argv[3])]
            : [await json(argv[0])];
const frame = JSON.stringify({ executionId, method: commands[command], args }) + "\n";
if (Buffer.byteLength(frame) > 70000) {
    throw new Error("CLI request exceeds its bound");
}
const socket = connect("/tmp/ulvia-sdk.sock");
let response = "";
socket.setTimeout(120000, () =>
    socket.destroy(new Error("SDK call timed out; inspect actual state before repeating a command")),
);
socket.on("data", (bytes) => {
    response += bytes;
    if (Buffer.byteLength(response) > 262144) {
        socket.destroy(new Error("SDK response exceeds its bound"));
    }
});
socket.on("connect", () => socket.end(frame));
await new Promise((resolve, reject) => {
    socket.on("error", reject);
    socket.on("end", resolve);
});
const result = JSON.parse(response);
if (result.error) {
    throw new Error(result.error);
}
process.stdout.write(JSON.stringify(result.value) + "\n");
