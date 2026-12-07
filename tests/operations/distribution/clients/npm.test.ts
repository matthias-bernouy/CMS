import { expect, test } from "bun:test";
import { prepareNpmPublication } from "../../../../infra/distribution/npm";
import { SDK_PACKAGE } from "../../../../infra/distribution/npm/registry";
import { npmFixture } from "../npm/fixture";

test.each(["1.0.26", "1.2.3-beta.1"])("SDK %s publishes exact bytes then promotes its own channel", async (version) => {
    const f = await npmFixture(version, SDK_PACKAGE);
    const reads: string[] = [];
    try {
        const publication = await prepareNpmPublication(
            f.archive,
            version,
            {
                ...f.transport,
                fetch: async (url, options) => {
                    reads.push(url);
                    return f.transport.fetch(url, options);
                },
            },
            SDK_PACKAGE,
        );
        await publication.publish();
        expect(f.tags.latest).toBe("1.0.0");
        await publication.promote();
        expect(f.tags[version.includes("-") ? "next" : "latest"]).toBe(version);
        await publication.publish();
        await publication.promote();
        expect(f.calls).toHaveLength(2);
        expect(f.calls[1]).toContain(`${SDK_PACKAGE}@${version}`);
        expect(reads.every((url) => url.includes("@cyaxis%2Fulvia-sdk/"))).toBe(true);
        expect(f.calls[0]).toContain(f.sdkArchive);
    } finally {
        await f.close();
    }
});

test("SDK preflight rejects CLI metadata without making a write", async () => {
    const f = await npmFixture("1.0.26", SDK_PACKAGE);
    try {
        await expect(
            prepareNpmPublication(
                f.archive,
                f.version,
                {
                    ...f.transport,
                    fetch: async () =>
                        Response.json({ name: "@cyaxis/ulvia", version: f.version, dist: { integrity: f.integrity } }),
                },
                SDK_PACKAGE,
            ),
        ).rejects.toThrow("different bytes");
        expect(f.calls).toEqual([]);
    } finally {
        await f.close();
    }
});
