import { mkdir, statfs, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
async function command(args: string[]) {
    const child = Bun.spawn(args, { stdout: "pipe", stderr: "ignore" });
    const timer = setTimeout(() => child.kill("SIGKILL"), 10000);
    try {
        const output = await new Response(child.stdout).text();
        if ((await child.exited) || output.length > 65536) {
            throw new Error("Compute host recovery command failed");
        }
        return output;
    } finally {
        clearTimeout(timer);
    }
}
/** An OS file lock is released on process death; a surviving lock file grants no authority. */
export async function acquireMicrovmHost(directory: string) {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    directory = await realpath(directory);
    const metadata = await stat(directory);
    if (!metadata.isDirectory() || (metadata.mode & 0o077) !== 0 || metadata.uid !== process.getuid!()) {
        throw new Error("Execution host state must be a private directory owned by this runtime user");
    }
    const filesystem = await statfs(directory);
    if (![0xef53, 0x9123683e, 0x58465342, 0x2fc12fc1, 0x01021994].includes(filesystem.type)) {
        throw new Error("Execution host state requires an admitted local filesystem");
    }
    const lock = Bun.spawn(
        [
            "flock",
            "--exclusive",
            "--nonblock",
            "--no-fork",
            join(directory, "host.lock"),
            "sh",
            "-c",
            "printf 'ULVIA_HOST_LOCKED\\n'; read ignored || exit 0",
        ],
        { stdin: "pipe", stdout: "pipe", stderr: "ignore" },
    );
    const reader = lock.stdout.getReader();
    const timer = setTimeout(() => lock.kill("SIGKILL"), 5000);
    let released = false;
    const release = async () => {
        if (released) {
            return;
        }
        released = true;
        lock.stdin.end();
        const deadline = setTimeout(() => lock.kill("SIGKILL"), 5000);
        try {
            await lock.exited;
        } finally {
            clearTimeout(deadline);
            reader.releaseLock();
        }
    };
    const assertHeld = () => {
        if (released || lock.exitCode !== null) {
            throw new Error("Execution host lease is no longer live");
        }
    };
    try {
        const ready = await reader.read();
        if (ready.done || new TextDecoder().decode(ready.value) !== "ULVIA_HOST_LOCKED\n") {
            throw new Error("Another execution host owns this local state, or OS locking is unavailable");
        }
        clearTimeout(timer);
        assertHeld();
        const hostId = createHash("sha256").update(directory).digest("hex");
        const names = (
            await command([
                "docker",
                "container",
                "ls",
                "-a",
                "--filter",
                `label=io.ulvia.execution.host=${hostId}`,
                "--format",
                "{{.Names}}",
            ])
        )
            .trim()
            .split("\n")
            .filter(Boolean);
        if (names.length > 64 || names.some((name) => !/^ulvia-managed-vmm-[a-f0-9-]{36}$/u.test(name))) {
            throw new Error("Invalid scoped VMM recovery inventory");
        }
        for (const name of names) {
            assertHeld();
            await command(["docker", "rm", "-f", name]);
        }
        return { hostId, epoch: crypto.randomUUID(), assertHeld, release };
    } catch (error) {
        await release();
        throw error;
    } finally {
        clearTimeout(timer);
    }
}
