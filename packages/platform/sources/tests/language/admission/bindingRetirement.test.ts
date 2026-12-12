import { expect, test } from "bun:test";
import { admitContractRelease, DEFAULT_RELEASE_LIMITS } from "@bernouy/ulvia-sources/language";
import { verifyEvolution } from "@bernouy/ulvia-sources/language/validation";
import { capabilityDocument, contractDocument } from "../support/fixtures";

async function release(version: string, retired = false, removed = false) {
    const capability = capabilityDocument();
    const primary = (capability.bindings as Record<string, unknown>[])[0]!;
    return admitContractRelease({
        ...contractDocument(),
        version,
        capabilities: [
            {
                ...capability,
                bindings: [
                    primary,
                    ...(!removed
                        ? [
                              {
                                  ...primary,
                                  id: "alternate",
                                  path: "/v1/alternate",
                                  ...(retired
                                      ? { deprecation: { retirement: true, reason: "Use the primary HTTP exposure." } }
                                      : {}),
                              },
                          ]
                        : []),
                ],
            },
        ],
    });
}

test("binding withdrawal requires a prior published retirement and a new major, preserving the operation", async () => {
    const source = await release("1.0.0");
    const retirement = await release("1.1.0", true);
    const minor = await release("1.2.0", false, true);
    const major = await release("2.0.0", false, true);
    const records = [source, retirement].map((admission) => ({ admission, publishedAt: new Date(0).toISOString() }));
    expect(() => verifyEvolution(retirement.release, records.slice(0, 1), DEFAULT_RELEASE_LIMITS)).not.toThrow();
    expect(() => verifyEvolution(major.release, records.slice(0, 1), DEFAULT_RELEASE_LIMITS)).toThrow();
    expect(() => verifyEvolution(minor.release, records, DEFAULT_RELEASE_LIMITS)).toThrow();
    expect(() => verifyEvolution(major.release, records, DEFAULT_RELEASE_LIMITS)).not.toThrow();
    expect(source.release.capabilities[0]!.bindings).toHaveLength(2);
});

test("binding retirement never authorizes schema, authority or surviving route changes", async () => {
    const before = await release("1.1.0", true);
    const next = await release("2.0.0", false, true);
    const history = [{ admission: before, publishedAt: new Date(0).toISOString() }];
    for (const change of [
        { access: "public" },
        {
            input: {
                type: "object",
                properties: {
                    recipient: { type: "string", format: "email", maxLength: 10 },
                    templateId: { type: "string", maxLength: 64 },
                },
                required: ["recipient", "templateId"],
            },
        },
        { bindings: [{ ...next.release.capabilities[0]!.bindings[0], path: "/changed" }] },
    ]) {
        const changed = await admitContractRelease({
            ...next.release,
            capabilities: [{ ...next.release.capabilities[0], ...change }],
        });
        expect(() => verifyEvolution(changed.release, history, DEFAULT_RELEASE_LIMITS)).toThrow();
    }
});

test("malformed binding retirement declarations refuse before release admission", async () => {
    const base = await release("1.1.0", true);
    for (const deprecation of [
        { retirement: false, reason: "Keep it" },
        { retirement: true, reason: " " },
        { retirement: true, reason: "Retire", permission: "bypass" },
    ]) {
        await expect(
            admitContractRelease({
                ...base.release,
                capabilities: base.release.capabilities.map((capability) => ({
                    ...capability,
                    bindings: capability.bindings.map((binding) => ({ ...binding, deprecation })),
                })),
            }),
        ).rejects.toThrow();
    }
});
