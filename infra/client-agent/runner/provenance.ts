import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { root } from "./docker";
export const rateSource =
    "https://learn.chatgpt.com/docs/pricing (checked 2026-12-06; credits per million tokens, Standard; estimate, not invoice)";
export function publishedCreditRates(model: string) {
    return model === "gpt-6-luna"
        ? { input: 2.5, cachedInput: 0.25, output: 12.5 }
        : model === "gpt-6-sol"
          ? { input: 50, cachedInput: 5, output: 250 }
          : null;
}
export async function clientProvenance(
    directory = join(root, "artifacts/client-sdk/consumer/node_modules/@cyaxis/ulvia-sdk"),
) {
    const digest = createHash("sha256");
    for (const name of ["package.json", "dist/index.js", "dist/node.js", "dist/cli.js", "SKILL.md", "README.md"]) {
        digest.update(name);
        try {
            digest.update(await readFile(join(directory, name)));
        } catch (error) {
            if (
                name !== "dist/node.js" ||
                !(error && typeof error === "object" && "code" in error && error.code === "ENOENT")
            ) {
                throw error;
            }
            digest.update("ABSENT");
        }
    }
    return {
        version: JSON.parse(await readFile(join(directory, "package.json"), "utf8")).version,
        digest: digest.digest("hex"),
    };
}

export async function codexVersion(): Promise<string> {
    const child = Bun.spawn(["codex", "--version"], { stdout: "pipe", stderr: "ignore" });
    const text = await new Response(child.stdout).text();
    if (await child.exited) {
        throw new Error("Cannot resolve Codex CLI version");
    }
    return text.trim();
}
