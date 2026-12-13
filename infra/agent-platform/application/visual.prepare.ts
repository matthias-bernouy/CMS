import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
process.umask(0o077);
const base = resolve(import.meta.dir, "../../../artifacts/agent-system");
const file = join(base, "configuration.json");
const operator = await Bun.file(file).json();
const root = join(base, "visual");
await mkdir(root, { recursive: true, mode: 0o700 });
const origin = "http://agent-visual.localhost:18800";
if (!(await Bun.file(join(root, "configuration.json")).exists())) {
    await Bun.write(
        join(root, "configuration.json"),
        JSON.stringify({
            root,
            origin,
            controlOrigin: operator.controlOrigin,
            network: operator.network,
            operatorRoot: base,
            creationKey: "native-agent-visual-v1",
        }),
    );
    await Bun.write(
        join(root, "administrator.json"),
        JSON.stringify({
            email: "visual-administrator@example.test",
            password: `Agent-${randomBytes(24).toString("base64url")}!`,
        }),
    );
}
if (!operator.extraOrigins?.includes(origin)) {
    operator.extraOrigins = [...(operator.extraOrigins ?? []), origin];
    await Bun.write(file, JSON.stringify(operator));
}
console.log(`Isolated visual journey configuration prepared: ${origin}`);
