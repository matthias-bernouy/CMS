import { AsyncLocalStorage } from "node:async_hooks";
import { createInterface } from "node:readline";
import { inspect } from "node:util";
import { readdir, lstat, readFile, mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
const pending = new Map();
const send = (value) => process.stdout.write(JSON.stringify(value) + "\n");
let sequence = 0;
const execution = new AsyncLocalStorage();
// Bun's default subprocess environment can retain its startup snapshot. Bind each child explicitly to its execution.
if (process.env.ULVIA_WORKSTATION === "1") {
    for (const name of ["spawn", "spawnSync"]) {
        const original = Bun[name].bind(Bun);
        Bun[name] = (command, options = {}) => {
            const supplied = Array.isArray(command) ? options : command;
            const configured = {
                ...supplied,
                env: { ...process.env, ...supplied.env, ULVIA_EXECUTION_ID: execution.getStore() },
            };
            return Array.isArray(command) ? original(command, configured) : original(configured);
        };
    }
}
const bridge = (method, args) =>
    new Promise((resolve, reject) => {
        const id = ++sequence;
        pending.set(id, { resolve, reject });
        send({ type: "call", id, method, args, executionId: execution.getStore() });
    });
globalThis.ulvia = Object.freeze(
    Object.fromEntries(
        [
            "search",
            "discover",
            "contracts",
            "describe",
            "help",
            "call",
            "searchDocumentation",
            "readDocumentation",
            "artifact",
        ].map((method) => [method, (...args) => bridge(method, args)]),
    ),
);
console.log = (...values) => {
    const text = values
        .map((value) =>
            typeof value === "string" ? value : inspect(value, { depth: 4, maxArrayLength: 30, maxStringLength: 4096 }),
        )
        .join(" ");
    send({
        type: "log",
        executionId: execution.getStore(),
        text: text.length > 16384 ? text.slice(0, 16320) + "\n[Output truncated; print focused fields.]" : text,
    });
};
console.error = console.log;
async function checkpoint(path = ".", files = []) {
    for (const name of await readdir(path)) {
        const target = path === "." ? name : `${path}/${name}`;
        const info = await lstat(target);
        if (info.isDirectory()) {
            await checkpoint(target, files);
        } else if (info.isFile() && info.size <= 1024 * 1024) {
            files.push({ path: target, content: (await readFile(target)).toString("base64") });
        } else {
            throw new Error("Persistent files must be regular files of at most 1 MiB");
        }
        if (files.length > 64 || JSON.stringify(files).length > 6 * 1024 * 1024) {
            throw new Error("Persistent workspace quota exceeded");
        }
    }
    return files;
}
let busy = false;
let currentExecution;
const cli =
    process.env.ULVIA_WORKSTATION === "1"
        ? await import("./cli-bridge.mjs").then(({ serveCli }) =>
              serveCli({ bridge, execution, current: () => currentExecution }),
          )
        : null;
function retireExecution() {
    currentExecution = undefined;
    delete process.env.ULVIA_EXECUTION_ID;
    cli?.retire();
}
const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of input) {
    try {
        const value = JSON.parse(line);
        if (value.type === "restore") {
            for (const file of value.files) {
                await mkdir(dirname(file.path), { recursive: true });
                await writeFile(file.path, Buffer.from(file.content, "base64"));
            }
            send({ type: "ready" });
        } else if (value.type === "checkpoint" && !busy) {
            send({ type: "checkpoint", files: await checkpoint() });
        } else if (value.type === "result") {
            const waiting = pending.get(value.id);
            pending.delete(value.id);
            if (value.error) {
                waiting?.reject(new Error(value.error));
            } else {
                waiting?.resolve(value.value);
            }
        } else if (value.type === "execute" && !busy) {
            busy = true;
            currentExecution = value.executionId;
            process.env.ULVIA_EXECUTION_ID = value.executionId;
            const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
            void execution
                .run(value.executionId, async () => new AsyncFunction(value.code)())
                .then(
                    () => {
                        retireExecution();
                        busy = false;
                        send({ type: "done", executionId: value.executionId });
                    },
                    (error) => {
                        retireExecution();
                        busy = false;
                        send({
                            type: "done",
                            executionId: value.executionId,
                            error: String(error.message).slice(0, 2048),
                        });
                    },
                );
        }
    } catch {
        send({ type: "done", error: "Invalid execution protocol" });
    }
}
