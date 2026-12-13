import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { docker } from "./infrastructure/deployment";
import type { LabConfig } from "../backend/types";
export async function loadConfig(workspace: string) {
    const directory = join(workspace, "artifacts/agent-lab");
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const path = join(directory, "config.json");
    let config: LabConfig;
    if (await Bun.file(path).exists()) {
        config = await Bun.file(path).json();
    } else {
        const hash = createHash("sha256")
            .update(await realpath(workspace))
            .digest("hex")
            .slice(0, 8);
        const image = (
            await docker(["image", "inspect", "cyaxis/ulvia-provider:1.0.27", "--format", "{{.Id}}"])
        ).stdout.trim();
        config = {
            root: directory,
            origin: "http://agent.localhost:18500",
            edgeUrl: "http://127.0.0.1:18501",
            providerUrl: "http://127.0.0.1:18503",
            network: `ulvia-lab-${hash}`,
            image,
            sandboxImage:
                "oven/bun:1.4.5-debian@sha256:3dddea58e1f8f2240eca906b023fedb944f9a8352515a35309fd0c879fe00aaa",
            operatorToken: randomBytes(32).toString("base64url"),
            edgeSecret: randomBytes(32).toString("base64url"),
            sessionSecret: randomBytes(32).toString("base64url"),
            kek: randomBytes(32).toString("hex"),
            model: "gpt-6-luna",
        };
        await Bun.write(path, JSON.stringify(config));
        await Bun.write(
            join(directory, "administrator.json"),
            JSON.stringify({
                email: "agent-admin@example.test",
                password: `Agent-${randomBytes(24).toString("base64url")}!`,
            }),
        );
        await Bun.write(
            join(directory, "control-administrator.json"),
            JSON.stringify({
                email: "agent-control@example.test",
                password: `Control-${randomBytes(24).toString("base64url")}!`,
            }),
        );
    }
    return { config, path, directory };
}
