import { expect, test } from "bun:test";
import { sha256Digest } from "@bernouy/binary-media";
import { admitSourceRelease, verifySourceReleaseGraphJson } from "@bernouy/ulvia-sources";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { sourceFixture, emptyReader } from "../fixture";

test("native admission refuses inherited redeclarations and overlapping routes", async () => {
    const value = await sourceFixture("example/base");
    const parent = await admitSourceRelease(value, emptyReader);
    const pin = { sourceId: parent.release.sourceId, version: parent.release.version, digest: parent.digest };
    const child = { ...(await sourceFixture("example/child")), extends: pin };
    const reader = { get: async () => parent };
    await expect(admitSourceRelease(child, reader)).rejects.toThrow("redeclare an inherited capability");
    await expect(
        admitSourceRelease(
            {
                ...child,
                capabilities: child.capabilities.map((capability) => ({ ...capability, id: "notes.other" })),
            },
            reader,
        ),
    ).rejects.toThrow("overlapping HTTP routes");
});

test("native admission snapshots document bytes before asynchronous verification", async () => {
    const text = "# Overview\n\nSource-owned documentation.\n";
    const bytes = new TextEncoder().encode(text);
    const value = {
        ...(await sourceFixture()),
        documentation: [
            { path: "overview.md", title: "Overview", byteLength: bytes.byteLength, digest: await sha256Digest(bytes) },
        ],
    };
    const pending = admitSourceRelease(value, emptyReader, [{ id: "docs/overview.md", bytes }]);
    bytes.fill(0);
    const source = await pending;
    expect(await source.documentationAssets![0]!.bytes.text()).toBe(text);
    await expect(admitSourceRelease(value, emptyReader, [{ id: "docs/overview.md", bytes }])).rejects.toThrow();
});

test("native JSON admission refuses delegation origins absent from its effective capabilities", async () => {
    await expect(
        admitSourceRelease(
            {
                ...(await sourceFixture()),
                delegation: {
                    sources: ["notes.unknown"],
                    allow: [{ contractId: "*", capabilityId: "*", effect: "query" }],
                },
            },
            emptyReader,
        ),
    ).rejects.toThrow("Unknown Source delegation origin");
});

test("invalid exact parent coordinates refuse before any parent download", async () => {
    for (const pin of [
        { sourceId: "../foreign", version: "1.0.0" },
        { sourceId: "example/base", version: "latest" },
    ]) {
        const raw = canonicalizeIJson({
            ...(await sourceFixture()),
            extends: { ...pin, digest: `sha256:${"a".repeat(64)}` },
        });
        let downloads = 0;
        await expect(
            verifySourceReleaseGraphJson(raw, await sha256Digest(new TextEncoder().encode(raw)), async () => {
                downloads++;
                return raw;
            }),
        ).rejects.toThrow();
        expect(downloads).toBe(0);
    }
});
