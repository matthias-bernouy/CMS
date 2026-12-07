import { createHash } from "node:crypto";
import { join } from "node:path";
import { expect } from "bun:test";
import { docker } from "../../../../../integration/instance/docker";

export const digest = (value: string | Uint8Array) => `sha256:${createHash("sha256").update(value).digest("hex")}`;
export const collectionId = "cyaxis-agency/general-blocs";
export async function fullBuildInput(directory: string) {
    const snapshotBytes = await Bun.file(join(directory, "general-blocs-0.2.0.snapshot.json")).text();
    expect(digest(snapshotBytes)).toBe("sha256:bb8e18584b6f58ed925e45e0572a2d7bc95dfd672b9eb5e642506d21681bf101");
    const snapshot = JSON.parse(snapshotBytes) as { sourceJson: string; releaseDigest: string };
    const canonicalJson = await Bun.file(join(directory, "general-blocs-0.2.0.release.json")).text();
    expect(digest(canonicalJson)).toBe(snapshot.releaseDigest);
    const source = JSON.parse(snapshot.sourceJson) as { files: { path: string; content: string }[]; assets: unknown[] };
    expect(source.assets).toHaveLength(0);
    const release = JSON.parse(canonicalJson) as { collectionId: string; version: string; assets: unknown[] };
    expect(release.collectionId).toBe(collectionId);
    expect(release.version).toBe("0.2.0");
    expect(release.assets).toHaveLength(0);
    const history = join(directory, "published-history-before-0.2.0.tar.gz");
    expect(digest(new Uint8Array(await Bun.file(history).arrayBuffer()))).toBe(
        "sha256:a093e2ad240d4d501863c1afb8d3b36db19f4edda61b2381b36b82ce59d34bb8",
    );
    return {
        sourceJson: snapshot.sourceJson,
        canonicalJson,
        expectedDigest: snapshot.releaseDigest,
        history,
        files: source.files.length,
    };
}
export async function restoreHistory(provider: string, history: string) {
    const script = `const fs=require("node:fs/promises");const base="/var/lib/cms/files";const roots=[];for(const entry of await fs.readdir(base)){const root=base+"/"+entry+"/repository";if(await Bun.file(root+"/.lock.sqlite").exists()||await fs.stat(root+"/releases").then(s=>s.isDirectory(),()=>false)){roots.push(root)}}if(roots.length!==1)throw new Error("Expected one isolated Registry");console.log(roots[0]);`;
    const root = (await docker(["exec", provider, "bun", "-e", script])).stdout.trim();
    const child = Bun.spawn(
        [
            "docker",
            "exec",
            "--interactive",
            provider,
            "tar",
            "-xzf",
            "-",
            "--no-same-owner",
            "--no-same-permissions",
            "-C",
            root,
        ],
        { stdin: Bun.file(history), stdout: "pipe", stderr: "pipe" },
    );
    const [code] = await Promise.all([
        child.exited,
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
    ]);
    expect(code).toBe(0);
}
export async function buildReports(provider: string): Promise<Record<string, unknown>[]> {
    const result = await docker([
        "exec",
        provider,
        "bun",
        "-e",
        `const f=Bun.file("/var/lib/cms/files/.full-build-report.json");console.log(await f.exists()?await f.text():"[]")`,
    ]);
    return JSON.parse(result.stdout);
}
