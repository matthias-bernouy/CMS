import { executionOutputBytes, unscopedFrameReply } from "./frames";
export class GuestExecutionError extends Error {
    constructor(
        message: string,
        readonly output: string,
    ) {
        super(message);
    }
}
import type { jailerLauncher } from "./jailer";
import { rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { connectChannel } from "./channel";
export async function spawnVmm(
    root: string,
    logPath: string,
    socketDirectory: string,
    launcher?: Awaited<ReturnType<typeof jailerLauncher>>,
) {
    const socket = join(socketDirectory, "api.sock");
    const vsock = join(socketDirectory, "vsock.sock");
    await rm(socket, { force: true });
    await rm(vsock, { force: true });
    const child = Bun.spawn(
        launcher?.args ?? [
            join(root, "firecracker-v1.18.0-x86_64"),
            "--api-sock",
            socket,
            "--id",
            "ulvia-managed-execution",
        ],
        {
            stdin: "pipe",
            stdout: "pipe",
            stderr: Bun.file(logPath),
            env: { PATH: "/usr/bin:/bin", LANG: "C.UTF-8" },
        },
    );
    const serial = Bun.file(logPath + ".serial").writer();
    let closed = false;
    let booted = false;
    let waiter: ReturnType<typeof Promise.withResolvers<void>> | undefined;
    let channel: Awaited<ReturnType<typeof connectChannel>> | undefined;
    const serialTask = (async () => {
        let received = 0;
        let tail = "";
        try {
            for await (const chunk of child.stdout) {
                received += chunk.byteLength;
                if (received > 4 * 1024 * 1024) {
                    throw new Error("MicroVM serial byte limit exceeded");
                }
                await serial.write(chunk);
                tail = (tail + new TextDecoder().decode(chunk)).slice(-1024);
                if (tail.includes("ULVIA_WORKER_STARTING")) {
                    booted = true;
                    waiter?.resolve();
                }
            }
        } finally {
            if (!booted) {
                waiter?.reject(new Error("Guest stopped before worker readiness"));
            }
            await serial.end();
        }
    })();
    void serialTask.catch((error) => {
        waiter?.reject(error);
        child.kill("SIGKILL");
    });
    let closing: Promise<void> | undefined;
    const close = (): Promise<void> => {
        if (closing) {
            return closing;
        }
        closed = true;
        closing = (async () => {
            channel?.close();
            waiter?.reject(new Error("MicroVM closed before boot"));
            try {
                if (launcher) {
                    await launcher.stop();
                }
            } finally {
                child.kill("SIGKILL");
                await child.exited;
                await serialTask.catch(() => {});
            }
        })();
        return closing;
    };
    try {
        const deadline = Date.now() + 60000;
        while (!(await stat(socket).catch(() => undefined))?.isSocket()) {
            if (child.exitCode !== null || Date.now() > deadline) {
                throw new Error("MicroVM API did not become ready");
            }
            await Bun.sleep(20);
        }
    } catch (error) {
        await close();
        throw error;
    }
    const send = async (value: unknown) => {
        if (closed || !channel) {
            throw new Error("Retired microVM channel");
        }
        await channel.send(value);
    };
    return {
        pid: child.pid,
        close,
        send,
        vsock,
        async waitBoot() {
            if (booted) {
                return;
            }
            if (child.exitCode !== null) {
                throw new Error("MicroVM stopped before boot");
            }
            waiter = Promise.withResolvers<void>();
            await waiter.promise;
        },
        async connect() {
            const deadline = Date.now() + 10000;
            for (;;) {
                try {
                    channel = await connectChannel(vsock);
                    return;
                } catch (error) {
                    if (closed || child.exitCode !== null || Date.now() > deadline) {
                        throw error;
                    }
                }
                await Bun.sleep(20);
            }
        },
        next: async () => {
            if (!channel || closed) {
                throw new Error("Retired microVM channel");
            }
            return channel.next();
        },
        async api(method: string, path: string, value: unknown, timeoutMilliseconds = 10_000) {
            if (closed) {
                throw new Error("Retired microVM channel");
            }
            const response = await fetch(`http://localhost${path}`, {
                method,
                unix: socket,
                headers: { "content-type": "application/json" },
                body: JSON.stringify(launcher ? launcher.translate(value) : value),
                signal: AbortSignal.timeout(timeoutMilliseconds),
            });
            const text = await response.text();
            if (!response.ok) {
                throw new Error(`MicroVM API ${path}: ${response.status} ${text.slice(0, 2000)}`);
            }
        },
        async execute(code: string, bridge?: (method: string, args: unknown[]) => Promise<unknown>) {
            const executionId = crypto.randomUUID();
            await send({ type: "execute", code, executionId });
            const logs: string[] = [];
            let totalBytes = 0;
            for (;;) {
                if (!channel) {
                    throw new Error("No microVM control connection");
                }
                const frame = await channel.next();
                try {
                    totalBytes = executionOutputBytes(frame, totalBytes);
                } catch (error) {
                    await close();
                    throw error;
                }
                const scope = unscopedFrameReply(frame, executionId);
                if (scope.kind === "retired") {
                    await close();
                    throw new Error("Retired execution frame refused");
                }
                if (scope.kind === "refused") {
                    await send(scope.reply);
                    continue;
                }
                if (scope.kind === "omit-log") {
                    continue;
                }
                if (frame.type === "log") {
                    logs.push(String(frame.text));
                }
                if (frame.type === "call") {
                    try {
                        if (!bridge || typeof frame.method !== "string" || !Array.isArray(frame.args)) {
                            throw new Error("This execution has no capability bridge");
                        }
                        const value = await bridge(frame.method, frame.args);
                        await send({ type: "result", id: frame.id, value });
                    } catch (error) {
                        await send({
                            type: "result",
                            id: frame.id,
                            error: error instanceof Error ? error.message : "Bridge refused",
                        });
                    }
                }
                if (frame.type === "done") {
                    if (frame.error) {
                        throw new GuestExecutionError(String(frame.error), logs.join("\n"));
                    }
                    return logs.join("\n");
                }
            }
        },
    };
}
