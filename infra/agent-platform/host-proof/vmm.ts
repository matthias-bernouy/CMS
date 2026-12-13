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
        launcher?.args ?? [join(root, "firecracker-v1.18.0-x86_64"), "--api-sock", socket, "--id", "ulvia-host-proof"],
        {
            stdin: "pipe",
            stdout: "pipe",
            stderr: Bun.file(logPath),
            env: { PATH: "/usr/bin:/bin", ULVIA_PROOF_HOST_SECRET: "host-only-proof" },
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
            await serial.end();
        }
    })();
    void serialTask.catch((error) => {
        waiter?.reject(error);
        child.kill("SIGKILL");
    });
    const close = async () => {
        if (closed) {
            return;
        }
        closed = true;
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
    };
    try {
        const deadline = Date.now() + 10000;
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
        async api(method: string, path: string, value: unknown) {
            if (closed) {
                throw new Error("Retired microVM channel");
            }
            const response = await fetch(`http://localhost${path}`, {
                method,
                unix: socket,
                headers: { "content-type": "application/json" },
                body: JSON.stringify(launcher ? launcher.translate(value) : value),
                signal: AbortSignal.timeout(10000),
            });
            const text = await response.text();
            if (!response.ok) {
                throw new Error(`MicroVM API ${path}: ${response.status} ${text.slice(0, 2000)}`);
            }
        },
        async execute(code: string) {
            await send({ type: "execute", code });
            const logs: string[] = [];
            for (;;) {
                if (!channel) {
                    throw new Error("No microVM control connection");
                }
                const frame = await channel.next();
                if (frame.type === "log") {
                    logs.push(String(frame.text));
                }
                if (frame.type === "call") {
                    await send({
                        type: "result",
                        id: frame.id,
                        error: "No capability authorization on this proof channel",
                    });
                }
                if (frame.type === "done") {
                    if (frame.error) {
                        throw new Error(String(frame.error));
                    }
                    return logs.join("\n");
                }
            }
        },
    };
}
