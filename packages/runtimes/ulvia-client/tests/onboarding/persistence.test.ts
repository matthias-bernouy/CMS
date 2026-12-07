import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

test.each(["expired", "closed"])(
    "a browser session (%s) cannot commit over a newer profile after a delayed disk write",
    async (mode) => {
        const child = Bun.spawn(
            [process.execPath, fileURLToPath(new URL("./fixtures/writeRace.ts", import.meta.url)), mode],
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
            reason: mode,
            origin: "https://replacement.test",
            temporaryFiles: 0,
        });
    },
    10_000,
);
