import { expect, test } from "bun:test";
import { readHistoricalContracts } from "@bernouy/ulvia-provider/build";
import { compareContractReleases } from "@bernouy/ulvia-sources/language/compatibility";
import metadata from "../../../../src/capabilities/features/compatibility/retained.json";
import coordinates from "./data/coordinates.json";

async function release(contractId: string, version: string) {
    const found = (await readHistoricalContracts()).find(
        ({ release }) => release.contractId === contractId && release.version === version,
    );
    expect(found).toBeDefined();
    return found!;
}

test("historical Content, Repository, Authoring and Installations coordinates keep all twelve exact reviewed identities", async () => {
    const history = await readHistoricalContracts();
    for (const [contractId, version, digest] of coordinates) {
        expect(
            history.some(
                (entry) =>
                    entry.release.contractId === contractId &&
                    entry.release.version === version &&
                    entry.digest === digest,
            ),
        ).toBe(true);
    }
});

test("archived Hosting 1.0 and 1.1 preserve their original capability sets before the historical primary election addition", async () => {
    const first = await release("ulvia/cms.hosting", "1.0.0");
    expect(first.digest).toBe("sha256:afa1b95ffb2cb7c23f3c233bb195cdeb0bb9026abfd0df933a9ff2798c99144c");
    expect(first.release.capabilities).toHaveLength(8);
    expect(first.release.capabilities.some(({ id }) => id.startsWith("zones."))).toBe(false);
    const second = await release("ulvia/cms.hosting", "1.1.0");
    expect(second.digest).toBe("sha256:89bfdbd3cbc8e66b334f2e93986008185036118d217dd76837433bc3a4b10d66");
    expect(second.release.capabilities).toHaveLength(12);
    const last = await release("ulvia/cms.hosting", "1.2.0");
    expect(last.release.capabilities.filter(({ id }) => id !== "instances.set-primary-domain")).toEqual([
        ...second.release.capabilities,
    ]);
    expect(second.release.capabilities.some(({ id }) => id === "instances.set-primary-domain")).toBe(false);
});

test("archived Installations 1.9 preserves the previously reviewed 1.6 capabilities and compatible additions", async () => {
    const before = await release("ulvia/cms.installations", "1.6.0");
    const after = await release("ulvia/cms.installations", "1.9.0");
    expect(before.digest).toBe("sha256:d6e8e6608db7737cd0b64c2d4e47b6dfa33231e345ab798d4e7a8a351b0b73b3");
    expect(compareContractReleases(before.release, after.release)).toMatchObject({
        validEvolution: true,
        consumerCompatible: true,
        requiredBump: "minor",
        declaredBump: "minor",
    });
    const ids = new Set(before.release.capabilities.map(({ id }) => id));
    expect(after.release.capabilities.filter(({ id }) => ids.has(id)).map(({ id }) => id)).toEqual([...ids]);
});

test("archived Access events and dependencies retain their original release boundaries", async () => {
    const first = await release("ulvia/cms.access", "1.0.0");
    expect(first.digest).toBe("sha256:da46389a522b67efc617c090109ff2b3c6050a3f9d79ef05a556477d37a28053");
    const second = await release("ulvia/cms.access", "1.1.0");
    expect(second.digest).toBe("sha256:873f01fadd4ade91abfc05fd2347c532b3d70bd5c5a6aeb987059f567bc3d9ef");
    expect(second.release.events ?? []).toHaveLength(0);
    const snapshot = metadata.find(({ digest }) => digest === second.digest)!;
    expect(Array.isArray(snapshot.requires)).toBe(true);
    expect(snapshot.requires?.some(({ contractId }) => contractId === "ulvia/cms.events")).toBe(false);
    const last = await release("ulvia/cms.access", "1.2.0");
    expect(last.release.events!.map(({ id }) => id)).toEqual(["account.created", "account.email-verified"]);
    expect(last.release.capabilities).toHaveLength(27);
    for (const before of [first, second]) {
        expect(compareContractReleases(before.release, last.release)).toMatchObject({
            validEvolution: true,
            consumerCompatible: true,
            requiredBump: "minor",
        });
        const ids = new Set(before.release.capabilities.map(({ id }) => id));
        expect(last.release.capabilities.filter(({ id }) => ids.has(id))).toEqual([...before.release.capabilities]);
    }
});
