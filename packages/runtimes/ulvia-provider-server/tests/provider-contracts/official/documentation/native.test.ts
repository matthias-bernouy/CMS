import { expect, test } from "bun:test";
import { CmsDocumentation } from "@bernouy/documentation";
import { documentationFixture } from "./fixture";

test("native documentation retains all exact Source ancestors, reuses only the current head and refuses substituted metadata", async () => {
    const f = await documentationFixture();
    const service = new CmsDocumentation(f.source);
    const reference = { contractId: f.parent.release.sourceId, releaseDigest: f.parent.digest, path: "guide.md" };
    expect((await service.get({ reference })).content).toBe(new TextDecoder().decode(f.bytes));
    expect(f.reads()).toBe(1);
    expect(f.metadataReads()).toBe(3);
    await service.get({ reference });
    expect(f.metadataReads()).toBe(3);
    f.substitute();
    await expect(service.get({ reference })).rejects.toMatchObject({ code: "CORE_UNAVAILABLE" });
    expect(f.reads()).toBe(2);
    f.remove();
    await expect(service.get({ reference })).rejects.toMatchObject({ code: "CORE_UNAVAILABLE" });
    expect(f.reads()).toBe(2);
    await service.close();
});
test("native documentation coalesces one bounded metadata load, rejects another head while pending and releases failed loads", async () => {
    const f = await documentationFixture();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    f.pause(() => gate);
    const pending = Array.from({ length: 16 }, () => f.source.resolve());
    const settled = Promise.allSettled(pending);
    try {
        for (let attempt = 0; attempt < 1000 && !f.metadataReads(); attempt++) {
            await Bun.sleep(1);
        }
        expect(f.metadataReads()).toBe(1);
        f.revise();
        await expect(f.source.resolve()).rejects.toMatchObject({ code: "CORE_UNAVAILABLE" });
    } finally {
        release();
    }
    const results = await settled;
    expect(results.every((result) => result.status === "rejected" && result.reason.code === "REVISION_CONFLICT")).toBe(
        true,
    );
    expect(f.metadataReads()).toBe(3);
    const current = await f.source.resolve();
    expect(current.releases).toHaveLength(3);
    expect(f.metadataReads()).toBe(6);
    expect(await f.source.isCurrent(current.revision)).toBe(true);
    f.revise();
    expect(await f.source.isCurrent(current.revision)).toBe(false);
});
test("native documentation bounds the union of selected Source ancestry before asset IO", async () => {
    const f = await documentationFixture();
    await f.selectChildren(128);
    await expect(f.source.resolve()).rejects.toMatchObject({ code: "CORE_UNAVAILABLE" });
    expect(f.metadataReads()).toBe(128);
    expect(f.reads()).toBe(0);
});
test("native documentation refuses more than 32 MiB of real admitted descriptions before asset IO", async () => {
    const f = await documentationFixture();
    await f.selectChildren(40, true);
    await expect(f.source.resolve()).rejects.toMatchObject({ code: "CORE_UNAVAILABLE" });
    expect(f.metadataReads()).toBeLessThan(41);
    expect(f.metadataReads()).toBeGreaterThan(1);
    expect(f.reads()).toBe(0);
}, 30_000);
