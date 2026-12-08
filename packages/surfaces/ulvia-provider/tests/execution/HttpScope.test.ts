import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { admitContractReleaseJson } from "@bernouy/ulvia-contracts";
import { capabilityBindings } from "@bernouy/ulvia-contracts/bindings";

const bootstrap = resolve(import.meta.dir, "../../../../runtimes/ulvia-cli/dist/bootstrap");
test("the complete official inventory exposes HTTP only and contains no withdrawn connection or tool lookups", async () => {
    const index = JSON.parse(await readFile(resolve(bootstrap, "index.json"), "utf8")) as { contracts: string[] };
    const seen = new Set<string>();
    let capabilities = 0;
    for (const path of index.contracts.filter((path) => !path.startsWith("contracts/retirement-"))) {
        const { release } = await admitContractReleaseJson(await readFile(resolve(bootstrap, path)));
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
