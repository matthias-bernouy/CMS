import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { startSandbox } from "../isolation/sandbox";
import type { LabConfig } from "../backend/types";
const enabled = process.env.ULVIA_AGENT_LAB_NATIVE === "1";
test.skipIf(!enabled)(
    "real code isolation, retained JS state, bounded private file checkpoint and cancellation",
    async () => {
        const config = (await Bun.file(
            resolve(import.meta.dir, "../../../artifacts/agent-lab/config.json"),
        ).json()) as LabConfig;
        const id = crypto.randomUUID();
        const controller = new AbortController();
        const refused = async () => {
            throw new Error("No capabilities granted in this isolation test");
        };
        let sandbox = await startSandbox(config, id);
        try {
            const first = await sandbox.execute(
                `const fs = await import('node:fs/promises'); globalThis.proof=42; await fs.writeFile('report.txt','retained'); console.log({secret:process.env.ULVIA_PROVIDER_OPERATOR_TOKEN ?? null,repo:await fs.access('/app/packages').then(()=>true).catch(()=>false),socket:await fs.access('/var/run/docker.sock').then(()=>true).catch(()=>false)}); try { await fetch('http://1.1.1.1',{signal:AbortSignal.timeout(800)}); console.log('NETWORK_OPEN'); } catch { console.log('NETWORK_BLOCKED'); }`,
                refused,
                controller.signal,
            );
            expect(first.error).toBeUndefined();
            expect(first.logs.join(" ")).toContain("secret: null");
            expect(first.logs.join(" ")).toContain("repo: false");
            expect(first.logs.join(" ")).toContain("socket: false");
            expect(first.logs.join(" ")).toContain("NETWORK_BLOCKED");
            expect(
                (await sandbox.execute("console.log(globalThis.proof)", refused, controller.signal)).logs.join(" "),
            ).toContain("42");
            expect((await sandbox.execute("console.log());", refused, controller.signal)).error).toBeDefined();
            expect(
                (
                    await sandbox.execute("console.log('VALID_AFTER_SYNTAX_ERROR')", refused, controller.signal)
                ).logs.join(" "),
            ).toContain("VALID_AFTER_SYNTAX_ERROR");
            const forwarded: unknown[] = [];
            const sdkResult = await sandbox.execute(
                "await ulvia.search('create page', {includeInput:true}); await ulvia.call('example/custom','anything',{}, {idempotencyKey:'task-1'}); console.log('SDK_FORWARDED');",
                async (method, args) => {
                    forwarded.push({ method, args });
                    return {};
                },
                controller.signal,
            );
            expect(sdkResult.logs.join(" ")).toContain("SDK_FORWARDED");
            expect(forwarded).toEqual([
                { method: "search", args: ["create page", { includeInput: true }] },
                { method: "call", args: ["example/custom", "anything", {}, { idempotencyKey: "task-1" }] },
            ]);
            await sandbox.close();
            await expect(
                sandbox.execute("await ulvia.call('anything','anything',{})", refused, controller.signal),
            ).rejects.toThrow();
            sandbox = await startSandbox(config, id);
            expect(
                (
                    await sandbox.execute(
                        "console.log(await (await import('node:fs/promises')).readFile('report.txt','utf8'))",
                        refused,
                        controller.signal,
                    )
                ).logs.join(" "),
            ).toContain("retained");
            const abort = new AbortController();
            setTimeout(() => abort.abort(), 200);
            await expect(sandbox.execute("while(true) {}", refused, abort.signal)).rejects.toThrow();
        } finally {
            await sandbox.close();
        }
    },
    60000,
);
