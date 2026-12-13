import { mkdir, rename, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { LabConfig } from "../backend/types";

import { validateFiles } from "./checkpoint";
export async function startSandbox(config: LabConfig, conversationId: string) {
    if (!/^[a-f0-9-]{36}$/.test(conversationId)) {
        throw new Error("Invalid workspace identifier");
    }
    const workspace = join(config.root, "workspaces");
    await mkdir(workspace, { recursive: true, mode: 0o700 });
    const checkpointPath = join(workspace, `${conversationId}.json`);
    const saved = Bun.file(checkpointPath);
    if ((await saved.exists()) && saved.size > 6 * 1024 * 1024) {
        throw new Error("Checkpoint size exceeded");
    }
    const files = validateFiles((await saved.exists()) ? await saved.json() : []);
    const name = `ulvia-agent-code-${conversationId}`;
    const child = Bun.spawn(
        [
            "docker",
            "run",
            "--rm",
            "--interactive",
            "--name",
            name,
            "--network",
            "none",
            "--read-only",
            "--cap-drop",
            "ALL",
            "--security-opt",
            "no-new-privileges:true",
            "--user",
            `${process.getuid!()}:${process.getgid!()}`,
            "--cpus",
            "1",
            "--memory",
            "256m",
            "--memory-swap",
            "256m",
            "--pids-limit",
            "32",
            "--tmpfs",
            "/tmp:rw,noexec,nosuid,nodev,size=16m",
            "--tmpfs",
            `/workspace:rw,nosuid,nodev,size=64m,uid=${process.getuid!()},gid=${process.getgid!()}`,
            "--mount",
            `type=bind,src=${resolve(import.meta.dir, "worker.mjs")},dst=/runtime/worker.mjs,readonly`,
            "--workdir",
            "/workspace",
            "--entrypoint",
            "bun",
            config.sandboxImage,
            "/runtime/worker.mjs",
        ],
        { stdin: "pipe", stdout: "pipe", stderr: "ignore" },
    );
    const reader = child.stdout.getReader();
    const decoder = new TextDecoder();
    let pending = "";
    let stopped = false;
    const close = async () => {
        if (stopped) {
            return;
        }
        stopped = true;
        const removal = Bun.spawn(["docker", "rm", "-f", name], { stdout: "ignore", stderr: "ignore" });
        await removal.exited;
        child.kill("SIGTERM");
        await child.exited;
        await reader.cancel().catch(() => {});
    };
    const next = async () => {
        for (;;) {
            const newline = pending.indexOf("\n");
            if (newline >= 0) {
                const line = pending.slice(0, newline);
                pending = pending.slice(newline + 1);
                return JSON.parse(line);
            }
            const part = await reader.read();
            if (part.done) {
                throw new Error("Sandbox stopped before completion");
            }
            pending += decoder.decode(part.value, { stream: true });
            if (pending.length > 6 * 1024 * 1024) {
                throw new Error("Sandbox protocol byte limit exceeded");
            }
        }
    };
    await child.stdin.write(JSON.stringify({ type: "restore", files }) + "\n");
    const startup = setTimeout(() => {
        void close();
    }, 30_000);
    try {
        if ((await next()).type !== "ready") {
            throw new Error("Sandbox initialization failed");
        }
    } catch (error) {
        await close();
        throw error;
    } finally {
        clearTimeout(startup);
    }
    return {
        name,
        close,
        async execute(code: string, call: (method: string, args: unknown[]) => Promise<unknown>, signal: AbortSignal) {
            signal.throwIfAborted();
            if (stopped) {
                throw new Error("Sandbox execution channel is closed");
            }
            const logs: string[] = [];
            let bytes = 0;
            const timer = setTimeout(() => {
                void close();
            }, 30_000);
            const abort = () => {
                void close();
            };
            signal.addEventListener("abort", abort, { once: true });
            try {
                await child.stdin.write(JSON.stringify({ type: "execute", code }) + "\n");
                for (;;) {
                    const value = await next();
                    bytes += Buffer.byteLength(JSON.stringify(value));
                    if (bytes > 128 * 1024) {
                        throw new Error("Sandbox output budget exceeded");
                    }
                    if (value.type === "call") {
                        try {
                            const result = await call(value.method, value.args);
                            await child.stdin.write(
                                JSON.stringify({ type: "result", id: value.id, value: result }) + "\n",
                            );
                        } catch (error) {
                            await child.stdin.write(
                                JSON.stringify({
                                    type: "result",
                                    id: value.id,
                                    error: String(error instanceof Error ? error.message : error),
                                }) + "\n",
                            );
                        }
                    } else if (value.type === "log") {
                        logs.push(String(value.text).slice(0, 16384));
                    } else if (value.type === "done") {
                        await child.stdin.write(JSON.stringify({ type: "checkpoint" }) + "\n");
                        const checkpoint = await next();
                        if (checkpoint.type !== "checkpoint") {
                            throw new Error(checkpoint.error ?? "Checkpoint failed");
                        }
                        const files = validateFiles(checkpoint.files);
                        const temporary = `${checkpointPath}.tmp`;
                        await writeFile(temporary, JSON.stringify(files), { mode: 0o600 });
                        await rename(temporary, checkpointPath);
                        return { logs, ...(value.error ? { error: value.error } : {}) };
                    } else {
                        throw new Error("Invalid sandbox protocol");
                    }
                }
            } finally {
                clearTimeout(timer);
                signal.removeEventListener("abort", abort);
            }
        },
    };
}
