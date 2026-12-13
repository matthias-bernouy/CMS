import { expect, test } from "bun:test";
import { nativeAccessGovernance } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/gateway/native/sources/authority/governance";
import { prepareOfficialSourceServices } from "@bernouy/ulvia-provider/sources";

test("native governance captures alias lookup and rejects another authority before identity IO", async () => {
    let reads = 0;
    let roleReads = 0;
    const identities = {
        value: "member",
        async resolve(issuer: { authorityId: string }, alias: string) {
            reads++;
            expect(issuer).toEqual({ authorityId: "authority" });
            expect(alias).toBe("alias");
            return this.value;
        },
    };
    const db = {
        collection: (name: string) => {
            expect(name).toBe("cms_administrator_authority");
            return {
                findOne: async () => {
                    roleReads++;
                    return {
                        _id: "authority",
                        revision: 1,
                        grants: [
                            { sub: "member", enabled: true, revision: 1, createdAt: new Date(), updatedAt: new Date() },
                        ],
                    };
                },
            };
        },
    };
    const governance = nativeAccessGovernance(db as never, identities, "authority");
    identities.resolve = async () => {
        throw new Error("Changed caller port must not be used");
    };
    expect(await governance.identities.resolve({ providerId: "foreign-authority" }, "alias")).toBeNull();
    expect(reads).toBe(0);
    expect(roleReads).toBe(0);
    expect(await governance.identities.resolve({ providerId: "authority" }, "alias")).toBe("member");
    expect(reads).toBe(1);
    expect(await governance.administrators.get("member")).toMatchObject({ enabled: true, revision: 1 });
    expect(roleReads).toBe(1);
    const services = prepareOfficialSourceServices({ governance } as never, undefined);
    expect(services.governance).toBe(governance);
    expect(await services.authoringAuthority!.administrator({ providerId: "authority", subjectId: "alias" })).toBe(
        true,
    );
    expect(await services.resolveRepositoryAccount!({ providerId: "authority", subjectId: "alias" } as never)).toBe(
        "member",
    );
    const before = { reads, roleReads };
    expect(await services.authoringAuthority!.administrator({ providerId: "foreign", subjectId: "alias" })).toBe(false);
    await expect(
        services.resolveRepositoryAccount!({ providerId: "foreign", subjectId: "alias" } as never),
    ).rejects.toHaveProperty("code", "ACTOR_UNAVAILABLE");
    expect({ reads, roleReads }).toEqual(before);
    const explicit = prepareOfficialSourceServices(
        {
            governance,
            authoringAuthority: { administrator: async () => false },
            resolveRepositoryAccount: async () => "explicit-account",
        } as never,
        undefined,
    );
    expect(await explicit.authoringAuthority!.administrator({ providerId: "authority", subjectId: "alias" })).toBe(
        false,
    );
    expect(await explicit.resolveRepositoryAccount!({ providerId: "authority", subjectId: "alias" } as never)).toBe(
        "explicit-account",
    );
    expect({ reads, roleReads }).toEqual(before);
});
