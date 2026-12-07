import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { docker } from "../docker";
import { clientProvenance } from "../provenance";

// Probe the actual read-only worker mount. Comparing only the host manifest misses forwarding bugs.
const probe = String.raw`
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const base = "/trial/node_modules/@cyaxis/ulvia-sdk";
const digest = crypto.createHash("sha256");
for (const name of ["package.json", "dist/index.js", "dist/node.js", "dist/cli.js", "SKILL.md", "README.md"]) {
    digest.update(name);
    try { digest.update(fs.readFileSync(path.join(base, name))); }
    catch (error) { if (name !== "dist/node.js" || error.code !== "ENOENT") { throw error; } digest.update("ABSENT"); }
}
console.log(JSON.stringify({version: JSON.parse(fs.readFileSync(path.join(base,"package.json"),"utf8")).version, digest: digest.digest("hex")}));
`;
export async function verifyWorkerPackage(worker: string, directory: string, requestedDirectory?: string) {
    const expected = await clientProvenance(requestedDirectory);
    const actual = JSON.parse(await docker(["exec", worker, "node", "--input-type=commonjs", "-e", probe])) as {
        version: string;
        digest: string;
    };
    const verified = actual.version === expected.version && actual.digest === expected.digest;
    await writeFile(join(directory, "runtime-package.json"), JSON.stringify({ expected, actual, verified }, null, 2), {
        mode: 0o600,
    });
    if (!verified) {
        throw new Error("Actual worker SDK does not match the requested package; model call refused");
    }
    return actual;
}
