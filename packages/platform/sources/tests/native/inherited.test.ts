import { expect, test } from "bun:test";
import { admitSourceRelease, resolveSource, verifySourceReleaseGraphJson } from "@bernouy/ulvia-sources";
import { parseContractRelease } from "@bernouy/ulvia-sources/language";
import { sourceFixture, emptyReader } from "../fixture";

test("an inherited-only Source retains exact parent capabilities without redeclaring them", async () => {
    const base = await admitSourceRelease(await sourceFixture(), emptyReader);
    const input = {
        ...(await sourceFixture("example/alternative")),
        capabilities: [],
        extends: { sourceId: base.release.sourceId, version: base.release.version, digest: base.digest },
    };
    const reader = {
        get: async (id: string, version: string) =>
            id === base.release.sourceId && version === base.release.version ? base : null,
    };
    const source = await admitSourceRelease(input, reader);
    const resolved = await resolveSource(reader, source);
    expect(source.release.capabilities).toEqual([]);
    expect(resolved.capabilities.map(({ owner, definition }) => [owner.sourceId, definition.id])).toEqual([
        [base.release.sourceId, "notes.available"],
    ]);
    const reopened = await verifySourceReleaseGraphJson(
        source.canonicalJson,
        source.digest,
        async () => base.canonicalJson,
    );
    expect(reopened.digest).toBe(source.digest);
    await expect(admitSourceRelease(input, emptyReader)).rejects.toThrow("Exact parent source is unavailable");
    const { extends: _parent, ...empty } = input;
    await expect(admitSourceRelease(empty, emptyReader)).rejects.toThrow("capabilities or events");
    expect(() =>
        parseContractRelease({
            kind: "contract",
            protocol: "ulvia-provider/v1",
            schemaDialect: "ulvia-schema/v1",
            contractId: base.release.sourceId,
            publisherId: base.release.publisherId,
            version: base.release.version,
            name: base.release.name,
            extends: { contractId: base.release.sourceId, version: base.release.version, digest: base.digest },
            capabilities: [],
        }),
    ).toThrow("capabilities or events");
});
