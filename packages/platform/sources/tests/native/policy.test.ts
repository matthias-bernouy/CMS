import { expect, test } from "bun:test";
import { admitSourceRelease } from "@bernouy/ulvia-sources";
import {
    normalizeSourceRequirements,
    normalizeSourceDelegation,
    sourceExecutionProjection,
} from "@bernouy/ulvia-sources/execution";
import { sourceFixture, emptyReader } from "../fixture";

test("native delegation uses Source coordinates while the explicit private engine view preserves its policy", async () => {
    const delegation = {
        sources: ["notes.available"],
        allow: [{ sourceId: "example/other", capabilityId: "read", effect: "query" as const }],
    };
    const source = await admitSourceRelease({ ...(await sourceFixture()), delegation }, emptyReader);
    expect(source.release.delegation).toEqual(delegation);
    expect(Object.hasOwn(source.release.delegation!.allow[0]!, "contractId")).toBe(false);
    expect((await sourceExecutionProjection(source)).provider?.implementations[0]?.delegation).toEqual({
        sources: delegation.sources,
        allow: [{ contractId: "example/other", capabilityId: "read", effect: "query" }],
    });
    const old = { ...delegation, allow: [{ contractId: "example/other", capabilityId: "read", effect: "query" }] };
    await expect(admitSourceRelease({ ...(await sourceFixture()), delegation: old }, emptyReader)).rejects.toThrow(
        "native Source delegation selector",
    );
    expect(() =>
        normalizeSourceDelegation({
            ...delegation,
            allow: [{ ...delegation.allow[0]!, contractId: "example/other" }],
        } as never),
    ).toThrow();
});

test("native requirement normalization cannot silently discard old or mixed coordinate fields", () => {
    const requirement = { sourceId: "example/other", capabilityId: "read", versionRange: "^1.0.0", optional: false };
    expect(normalizeSourceRequirements([requirement])).toEqual([requirement]);
    expect(() => normalizeSourceRequirements([{ ...requirement, contractId: "example/other" }] as never)).toThrow(
        "requirement fields",
    );
    const { sourceId: contractId, ...fields } = requirement;
    expect(() => normalizeSourceRequirements([{ ...fields, contractId }] as never)).toThrow("requirement fields");
});
