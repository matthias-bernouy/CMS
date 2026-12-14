import { chmod } from "node:fs/promises";
import { join } from "node:path";
import { bunImage } from "../../../../infra/sandbox/firecracker/assets";
export type JailerOptions = {
    root: string;
    rootfs: string;
    workspace: string;
    snapshots: string;
    control: string;
    restore: boolean;
};
export async function jailerLauncher(options: JailerOptions) {
    const name = `ulvia-jailed-proof-${crypto.randomUUID()}`;
    const prefix = "/srv/jailer/firecracker/proof/root";
    const binary = join(options.root, "firecracker-v1.18.0-x86_64");
    const jailer = join(options.root, "jailer-v1.18.0-x86_64");
    await chmod(binary, 0o755);
    await chmod(jailer, 0o755);
    const bind = (source: string, target: string, readonly = false) => [
        "--mount",
        `type=bind,src=${source},dst=${target}${readonly ? ",readonly" : ""}`,
    ];
    const args = [
        "docker",
        "run",
        "--rm",
        "--name",
        name,
        "--network",
        "none",
        "--read-only",
        "--cpus",
        "1",
        "--memory",
        "512m",
        "--memory-swap",
        "512m",
        "--pids-limit",
        "64",
        "--cap-drop",
        "ALL",
        ...["SYS_ADMIN", "SYS_CHROOT", "MKNOD", "SETUID", "SETGID", "CHOWN", "DAC_OVERRIDE"].flatMap((cap) => [
            "--cap-add",
            cap,
        ]),
        "--security-opt",
        "no-new-privileges:true",
        "--security-opt",
        "apparmor=unconfined",
        "--security-opt",
        `seccomp=${join(options.root, "jailer-seccomp.json")}`,
        "--device",
        "/dev/kvm",
        "--device-cgroup-rule",
        "c 10:200 m",
        "--tmpfs",
        "/srv/jailer:rw,exec,dev,nosuid,size=16m",
        ...bind(binary, "/opt/firecracker", true),
        ...bind(jailer, "/opt/jailer", true),
        ...bind(join(options.root, "vmlinux-6.1.188"), `${prefix}/vmlinux`, true),
        ...bind(options.rootfs, `${prefix}/rootfs.ext4`, true),
        ...bind(options.workspace, `${prefix}/workspace.ext4`),
        ...bind(options.snapshots, `${prefix}/snapshots`, options.restore),
        ...bind(options.control, `${prefix}/control`),
        "--entrypoint",
        "/opt/jailer",
        bunImage,
        "--id",
        "proof",
        "--exec-file",
        "/opt/firecracker",
        "--uid",
        "1000",
        "--gid",
        "1000",
        "--cgroup-version",
        "2",
        "--parent-cgroup",
        "ulvia-external-container",
        "--chroot-base-dir",
        "/srv/jailer",
        "--resource-limit",
        "no-file=128",
        "--resource-limit",
        "fsize=536870912",
        "--",
        "--api-sock",
        "/control/api.sock",
    ];
    const translations = new Map([
        [join(options.root, "vmlinux-6.1.188"), "/vmlinux"],
        [options.rootfs, "/rootfs.ext4"],
        [options.workspace, "/workspace.ext4"],
        [join(options.control, "vsock.sock"), "/control/vsock.sock"],
        [join(options.snapshots, "state.snapshot"), "/snapshots/state.snapshot"],
        [join(options.snapshots, "memory.snapshot"), "/snapshots/memory.snapshot"],
    ]);
    const translate = (value: unknown): unknown => {
        if (typeof value === "string") {
            return translations.get(value) ?? value;
        }
        if (Array.isArray(value)) {
            return value.map(translate);
        }
        if (value && typeof value === "object") {
            return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, translate(item)]));
        }
        return value;
    };
    return {
        args,
        translate,
        async stop() {
            const child = Bun.spawn(["docker", "rm", "-f", name], { stdout: "ignore", stderr: "ignore" });
            const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
            try {
                if (await child.exited) {
                    throw new Error("Jailer termination was not confirmed; resources remain uncertain");
                }
            } finally {
                clearTimeout(timer);
            }
        },
        async inspect() {
            const command = Bun.spawn(["docker", "inspect", "--format", "{{.State.Pid}}", name], {
                stdout: "pipe",
                stderr: "ignore",
            });
            const pid = Number((await new Response(command.stdout).text()).trim());
            if ((await command.exited) || !Number.isSafeInteger(pid) || pid <= 1) {
                throw new Error("Jailed process PID unavailable");
            }
            const status = await Bun.file(`/proc/${pid}/status`).text();
            const cgroup = (await Bun.file(`/proc/${pid}/cgroup`).text())
                .split("\n")
                .find((line) => line.startsWith("0::"))
                ?.slice(3);
            if (!cgroup?.startsWith("/") || cgroup.split("/").includes("..")) {
                throw new Error("Jailed cgroup path unavailable");
            }
            const values = await Promise.all(
                ["memory.max", "pids.max", "cpu.max"].map((key) => Bun.file(`/sys/fs/cgroup${cgroup}/${key}`).text()),
            );
            return (
                status
                    .split("\n")
                    .filter((line) => /^(Name|Uid|Gid|CapEff|CapPrm|NoNewPrivs|Seccomp|Seccomp_filters):/u.test(line))
                    .join("\n") +
                `\nMEMORY_LIMIT=${values[0]?.trim()}\nPIDS_LIMIT=${values[1]?.trim()}\nCPU_LIMIT=${values[2]?.trim()}`
            );
        },
    };
}
