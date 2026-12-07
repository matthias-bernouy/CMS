import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, lstatSync, symlinkSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { SchemaFile } from "../src/schemaFile";
import type { CapabilitySummary } from "@bernouy/ulvia-client";
const credential = "a".repeat(64);
const key = (id: string) => JSON.stringify([credential, "example/content", id]);
const value = (id: string): CapabilitySummary => ({
    contractId: "example/content",
    contractName: "Content",
    id,
    version: "1.0.0",
    releaseDigest: `sha256:${"b".repeat(64)}`,
    description: "Read",
    access: "admin",
    behavior: { effect: "query", execution: "sync" },
    docs: [],
    definitionJson: JSON.stringify({ id }),
});
test("disk metadata has entry/byte/expiry bounds, fences scopes, and never follows a cache symlink", () => {
    const root = mkdtempSync(join(tmpdir(), "ulvia-schema-"));
    let now = 0;
    try {
        const cache = new SchemaFile(root, "site/catalogue", credential, () => now);
        for (let i = 0; i < 40; i++) {
            cache.write(key(String(i)), { value: value(String(i)), expires: 10 });
        }
        expect(cache.read(key("0"))).toBeUndefined();
        expect(cache.read(key("39"))?.expires).toBe(10);
        const path = join(root, "schemas.json");
        expect(lstatSync(path).size).toBeLessThanOrEqual(256 * 1024);
        expect(lstatSync(path).mode & 0o077).toBe(0);
        expect(new SchemaFile(root, "new/catalogue", credential, () => now).read(key("39"))).toBeUndefined();
        expect(new SchemaFile(root, "site/catalogue", "c".repeat(64), () => now).read(key("39"))).toBeUndefined();
        now = 11;
        expect(cache.read(key("39"))).toBeUndefined();
        const target = join(root, "sentinel");
        writeFileSync(target, "untouched");
        rmSync(path);
        symlinkSync(target, path);
        expect(cache.read(key("39"))).toBeUndefined();
        cache.write(key("new"), { value: value("new"), expires: 20 });
        expect(readFileSync(target, "utf8")).toBe("untouched");
        cache.clear();
        expect(cache.read(key("new"))).toBeUndefined();
        const publicDir = join(root, "public");
        mkdirSync(publicDir, { mode: 0o755 });
        expect(() => new SchemaFile(publicDir, "scope", credential)).toThrow("private");
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
test("corrupt, oversize and mismatched plans are cache misses without weakening metadata validation", () => {
    const root = mkdtempSync(join(tmpdir(), "ulvia-schema-"));
    try {
        const cache = new SchemaFile(root, "scope", credential, () => 0);
        const file = join(root, "schemas.json");
        for (const text of [
            "invalid",
            "x".repeat(256 * 1024 + 1),
            JSON.stringify({
                schema: "ulvia.schema-cache.v1",
                scope: "scope",
                entries: [{ key: key("get"), expires: 10, value: value("delete") }],
            }),
        ]) {
            writeFileSync(file, text, { mode: 0o600 });
            expect(cache.read(key("get"))).toBeUndefined();
        }
        const large = { ...value("huge"), description: "x".repeat(300 * 1024) };
        cache.write(key("huge"), { value: large, expires: 10 });
        expect(cache.read(key("huge"))).toBeUndefined();
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
