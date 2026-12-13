import { expect, test } from "bun:test";
import { reviewSystemUpgrade } from "../../../../src/runtime/instances/system/execution/upgrades";
import { previousInstance } from "./fixture";

test("ordinary system review refuses withdrawn exact releases without rewriting their installed state", async () => {
    for (const control of [false, true]) {
        const f = await previousInstance(control);
        const before = structuredClone(f.installed);
        const available = await f.system.available();
        const input = {
            expectedRevision: 1,
            administratorSub: "local:admin",
            manifestDigest: available.manifest.digest,
        };
        expect(f.source.manifest.version).toBe("1.9.0");
        expect(f.source.manifest.digest).toBe(
            "sha256:8f04a28e10cb8f85f3347c4fd760136842ea7ac0d69d7c291f4e02fccd9a592e",
        );
        expect(available.manifest.version).toBe("3.2.0");
        for (let attempt = 0; attempt < 2; attempt++) {
            await expect(
                reviewSystemUpgrade(
                    f.instance,
                    input,
                    f.stores,
                    f.support,
                    f.system,
                    f.installed.installation.endpoint,
                ),
            ).rejects.toThrow("explicit unified-sources migration");
            expect(f.installed).toEqual(before);
        }
        const target = await f.system.upgrade(f.source);
        expect(target.contracts.some(({ contractId }) => contractId === "ulvia/cms.hosting")).toBe(control);
        expect(
            target.contracts.some(({ contractId }) =>
                [
                    "ulvia/cluster.logs",
                    "ulvia/agents.operator",
                    "ulvia/provider.tls",
                    "ulvia/provider.routing",
                    "ulvia/repository",
                ].includes(contractId),
            ),
        ).toBe(false);
    }
}, 20000);
