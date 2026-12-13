import { readFile } from "node:fs/promises";
const sdk = await readFile(new URL("./workspace.mjs", import.meta.url), "utf8");
const previous = await readFile(new URL("./legacy-v2.mjs", import.meta.url), "utf8");
const preamble = (source: string, version: string) =>
    `/* Ulvia workspace file SDK ${version}: trusted host preamble. */\n{\n${source}\n}\n/* Ulvia user task begins. */\n`;
const prefix = preamble(sdk, "v3");
const previousPrefix = preamble(previous, "v2");
if (prefix.length > 8192) {
    throw new Error("Workspace SDK exceeds its reserved code budget");
}
/** The receipt binds the exact proposal, including its immutable trusted SDK revision. */
export function workspaceExecutionCode(code: string) {
    if (code.length > 8192) {
        throw new Error("Split task code into chunks of at most 8192 characters");
    }
    return prefix + code;
}
export function workspaceLogicalCode(code: string) {
    for (const trusted of [prefix, previousPrefix]) {
        if (code.startsWith(trusted)) {
            return code.slice(trusted.length);
        }
    }
    return code;
}
