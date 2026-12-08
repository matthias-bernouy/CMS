import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

test.each([
    ["expired", "token"],
    ["closed", "token"],
    ["expired", "password"],
    ["closed", "password"],
])(
    "a browser session (%s, %s) cannot commit over a newer profile after a delayed disk write",
    async (mode, authentication) => {
        const child = Bun.spawn(
            [
                process.execPath,
                fileURLToPath(new URL("./fixtures/writeRace.ts", import.meta.url)),
                mode,
                authentication,
            ],
            {
                stdout: "pipe",
                stderr: "pipe",
            },
        );
        const [code, stdout, stderr] = await Promise.all([
            child.exited,
            new Response(child.stdout).text(),
            new Response(child.stderr).text(),
        ]);
        expect(stderr).toBe("");
        expect(code).toBe(0);
        expect(JSON.parse(stdout)).toEqual({
            connected: false,
            revocations: authentication === "password" ? 1 : 0,
            reason: mode,
            origin: "https://replacement.test",
            temporaryFiles: 0,
        });
    },
    10_000,
);
