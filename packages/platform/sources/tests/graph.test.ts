import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { verifySourceReleaseGraphJson } from "@bernouy/ulvia-sources";
import { sourceGraphFixture } from "./graphFixture";
import { sourceFixture } from "./fixture";

test("graph re-reading retains every verified ancestor and fetches each exact parent once", async () => {
    const { leaf, reader } = await sourceGraphFixture();
    const requested: string[] = [];
    const reread = await verifySourceReleaseGraphJson(leaf.canonicalJson, leaf.digest, async (pin) => {
        requested.push(`${pin.sourceId}@${pin.version}`);
        const source = (await reader.get(pin.sourceId, pin.version))!;
        expect(source.digest).toBe(pin.digest);
        return source.canonicalJson;
    });
    expect(reread.canonicalJson).toBe(leaf.canonicalJson);
    expect(reread.digest).toBe(leaf.digest);
    expect(requested).toEqual(["example/middle@1.0.0", "example/base@1.0.0"]);
});

test("graph re-reading still refuses wrong grandparent bytes and mismatched exact coordinates", async () => {
    const { sources, leaf, reader } = await sourceGraphFixture();
    await expect(
        verifySourceReleaseGraphJson(leaf.canonicalJson, leaf.digest, async (pin) => {
            const source = (await reader.get(pin.sourceId, pin.version))!;
            return pin.sourceId === "example/base" ? `${source.canonicalJson} ` : source.canonicalJson;
        }),
    ).rejects.toThrow();
    const base = sources[0]!;
    const raw = canonicalizeIJson({
        ...leaf.release,
        extends: { sourceId: "example/other", version: base.release.version, digest: base.digest },
    });
    const digest = `sha256:${createHash("sha256").update(raw).digest("hex")}`;
    await expect(verifySourceReleaseGraphJson(raw, digest, async () => base.canonicalJson)).rejects.toThrow(
        "coordinate mismatch",
    );
});

test("graph re-reading bounds parent downloads before admitting an excessive lineage", async () => {
    const entries = [];
    for (let index = 0; index < 25; index++) {
        const parent = entries.at(-1);
        const raw = canonicalizeIJson({
            ...(await sourceFixture(`example/level-${index}`)),
            ...(parent ? { extends: parent.pin } : {}),
        });
        const digest = `sha256:${createHash("sha256").update(raw).digest("hex")}` as const;
        entries.push({ raw, pin: { sourceId: `example/level-${index}`, version: "1.0.0", digest } });
    }
    const leaf = entries.at(-1)!;
    let downloads = 0;
    await expect(
        verifySourceReleaseGraphJson(leaf.raw, leaf.pin.digest, async (pin) => {
            downloads++;
            return entries.find((entry) => entry.pin.digest === pin.digest)!.raw;
        }),
    ).rejects.toThrow("bound");
    expect(downloads).toBe(24);
});
