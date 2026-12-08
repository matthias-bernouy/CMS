import { expect, test } from "bun:test";
import { appendFile, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { publicationFixture } from "./fixture";

test("a later release cannot silently reuse the previous release's upgrade baseline", async () => {
    const f = await publicationFixture("1.0.28");
    try {
        await expect(f.publish()).rejects.toThrow("No reviewed upgrade baseline configured");
        expect(f.calls).toEqual([]);
    } finally {
        await f.close();
    }
});

test("publication refuses before any remote call without exact upgrade evidence", async () => {
    for (const phase of ["all", "runtime", "catalogue"] as const) {
        const f = await publicationFixture();
        try {
            await rm(join(f.destination, "upgrade-validation.json"));
            await expect(f.publish(phase)).rejects.toThrow("Missing or stale upgrade validation");
            expect(f.calls).toEqual([]);
        } finally {
            await f.close();
        }
    }
});

test("stale build evidence, incomplete scenarios and modified test logs refuse before publication", async () => {
    for (const change of ["build", "checks", "log"] as const) {
        const f = await publicationFixture();
        try {
            const path = join(f.destination, "upgrade-validation.json");
            const proof = JSON.parse(await readFile(path, "utf8"));
            if (change === "build") {
                proof.buildDigest = "0".repeat(64);
            }
            if (change === "checks") {
                proof.checks = ["baseline-upgrade"];
            }
            if (change === "log") {
                await appendFile(join(f.destination, proof.logFile), "altered\n");
            }
            await writeFile(path, JSON.stringify(proof));
            await expect(f.publish()).rejects.toThrow("Missing or stale upgrade validation");
            expect(f.calls).toEqual([]);
        } finally {
            await f.close();
        }
    }
});
