import { officialSnapshot } from "../../officialSourcesFixture";
import { expect, test } from "bun:test";
import { capabilityBindings } from "@bernouy/ulvia-sources/language/bindings";

test("the complete official inventory exposes HTTP only and contains no withdrawn connection or tool lookups", async () => {
    const seen = new Set<string>();
    let capabilities = 0;
    for (const { release } of (await officialSnapshot()).contracts) {
        seen.add(release.contractId);
        expect(release.capabilities.length).toBeGreaterThan(0);
        for (const capability of release.capabilities) {
            capabilities++;
            expect(capability.id).not.toContain("mcp");
            const bindings = capabilityBindings(capability);
            expect(bindings.length).toBeGreaterThan(0);
            expect(bindings.every(({ transport }) => transport === "http")).toBe(true);
            if (release.contractId === "ulvia/cms.hosting") {
                expect(capability.access).toBe("admin");
            }
            if (
                release.contractId === "ulvia/cms.observability" &&
                ["logs.query", "logs.get", "logs.aggregate"].includes(capability.id)
            ) {
                expect(capability.access).toBe("admin");
                expect(capability.behavior.effect).toBe("query");
            }
        }
    }
    for (const contractId of [
        "ulvia/cms.access",
        "ulvia/cms.installations",
        "ulvia/cms.content",
        "ulvia/cms.files",
        "ulvia/repository",
    ]) {
        expect(seen.has(contractId)).toBe(true);
    }
    expect(capabilities).toBeGreaterThan(200);
});
