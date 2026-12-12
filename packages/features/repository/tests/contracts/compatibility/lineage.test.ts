import { describe, expect, test } from "bun:test";
import {
    admitContractRelease,
    effectiveLineageCapabilities,
    findImplementedContract,
    parseContractRelease,
    resolveContractLineage,
    resolveContract,
} from "@bernouy/ulvia-sources/language";
import { InMemoryReleaseCatalogue } from "repository/contracts/default-implementation/memory/InMemoryReleaseCatalogue";
import { publishContractSet } from "repository/contracts/core/catalogue/publishContractSet";
import { compareContractReleases } from "@bernouy/ulvia-sources/language/compatibility";
import { capabilityDocument, contractDocument } from "../../../../../platform/sources/tests/language/support/fixtures";

describe("contract specialization", () => {
    test("parses one exact parent reference", () => {
        const release = parseContractRelease(
            contractDocument({
                contractId: "ulvia/communication.email.smtp",
                extends: {
                    contractId: "ulvia/communication.email",
                    version: "1.0.0",
                    digest: digest("a"),
                },
            }),
        );

        expect(release.extends).toEqual({
            contractId: "ulvia/communication.email",
            version: "1.0.0",
            digest: digest("a"),
        });
        expect(() =>
            parseContractRelease(
                contractDocument({
                    extends: { contractId: "ulvia/communication.email", version: "1.0.0", digest: digest("a") },
                }),
            ),
        ).toThrow("cannot extend itself");
    });

    test("publishes an additive specialization after its pinned parent", async () => {
        const parent = await admitContractRelease(contractDocument({ version: "1.0.0" }));
        const smtp = capabilityDocument({
            id: "email.smtp.configure",
            bindings: [
                { id: "http", transport: "http", method: "PUT", path: "/v1/smtp/configuration", input: { body: true } },
            ],
        });
        const child = await admitContractRelease(
            contractDocument({
                contractId: "ulvia/communication.email.smtp",
                name: "SMTP Email",
                version: "1.0.0",
                extends: parentReference(parent),
                capabilities: [smtp],
            }),
        );
        const catalogue = new InMemoryReleaseCatalogue();

        const published = await publishContractSet(catalogue, [child, parent]);
        const lineage = await resolveContractLineage(catalogue, child.release);

        expect(published.map(({ release }) => release.contractId)).toEqual([
            "ulvia/communication.email",
            "ulvia/communication.email.smtp",
        ]);
        expect(lineage.map(({ contractId }) => contractId)).toEqual([
            "ulvia/communication.email.smtp",
            "ulvia/communication.email",
        ]);
        expect(await findImplementedContract(catalogue, child.release, "ulvia/communication.email")).toEqual(
            parent.release,
        );
        expect(effectiveLineageCapabilities(lineage).map(({ id }) => id)).toEqual([
            "email.message.send",
            "email.smtp.configure",
        ]);
    });

    test("rejects redeclared or unpinned inherited capabilities", async () => {
        const parent = await admitContractRelease(contractDocument({ version: "1.0.0" }));
        const catalogue = new InMemoryReleaseCatalogue();
        await catalogue.publish(parent);
        const specialized = (capabilities: readonly Record<string, unknown>[], digestValue = parent.digest) =>
            admitContractRelease(
                contractDocument({
                    contractId: "ulvia/communication.email.smtp",
                    version: "1.0.0",
                    extends: { ...parentReference(parent), digest: digestValue },
                    capabilities,
                }),
            );

        await expect(
            catalogue.publish(await specialized([capabilityDocument({ id: "email.message.send" })])),
        ).rejects.toThrow("cannot redeclare inherited capability");
        await expect(
            catalogue.publish(await specialized([capabilityDocument({ id: "smtp.configure" })], digest("b"))),
        ).rejects.toThrow("is not published");
    });

    test("treats changing the exact parent as a major evolution", () => {
        const previous = parseContractRelease(
            contractDocument({
                contractId: "ulvia/communication.email.smtp",
                version: "1.0.0",
                extends: { contractId: "ulvia/communication.email", version: "1.0.0", digest: digest("a") },
            }),
        );
        const next = parseContractRelease({
            ...previous,
            version: "1.1.0",
            extends: { ...previous.extends, version: "1.1.0", digest: digest("b") },
        });

        expect(compareContractReleases(previous, next)).toMatchObject({
            validEvolution: false,
            requiredBump: "major",
            issues: expect.arrayContaining([expect.objectContaining({ code: "parent_changed" })]),
        });
    });
});

function parentReference(parent: Awaited<ReturnType<typeof admitContractRelease>>) {
    return {
        contractId: parent.release.contractId,
        version: parent.release.version,
        digest: parent.digest,
    };
}

function digest(character: string): `sha256:${string}` {
    return `sha256:${character.repeat(64)}`;
}

test("resolved contracts preserve canonical artifacts and the owner of inherited capabilities", async () => {
    const parent = await admitContractRelease(contractDocument({ version: "1.0.0" }));
    const child = await admitContractRelease(
        contractDocument({
            contractId: "ulvia/communication.email.smtp",
            version: "1.0.0",
            extends: parentReference(parent),
            capabilities: [capabilityDocument({ id: "smtp.configure" })],
        }),
    );
    const catalogue = new InMemoryReleaseCatalogue();
    await publishContractSet(catalogue, [child, parent]);
    const resolved = await resolveContract(catalogue, child);
    expect(resolved.release).toBe(child.release);
    expect(resolved.digest).toBe(child.digest);
    expect(resolved.release.capabilities.map(({ id }) => id)).toEqual(["smtp.configure"]);
    expect(resolved.capabilities.map(({ owner, definition }) => [owner.contractId, definition.id])).toEqual([
        [parent.release.contractId, "email.message.send"],
        [child.release.contractId, "smtp.configure"],
    ]);
    expect(resolved.lineage.map(({ digest }) => digest)).toEqual([child.digest, parent.digest]);
    expect(Object.isFrozen(resolved.capabilities)).toBe(true);
    expect((await admitContractRelease(resolved.release)).digest).toBe(child.digest);
});
