import { expect, test } from "bun:test";
import { compileOfficialFeatures } from "@bernouy/ulvia-provider/build";
import { compileProviderRoutes } from "../../../src/transport/aggregate/routes";
test("the official HTTP surface mounts the exact generic Agent namespace and refuses lookalike or foreign namespaces", async () => {
    const build = await compileOfficialFeatures();
    const agents = build.implementedContracts.find((item) => item.release.contractId === "ulvia/agents")!;
    expect(agents).toBeDefined();
    expect(() => compileProviderRoutes([agents])).not.toThrow();
    for (const contractId of ["foreign/agents", "ulvia/agents.extra", "ulvia/sandbox-escape"]) {
        expect(() => compileProviderRoutes([{ ...agents, release: { ...agents.release, contractId } }])).toThrow(
            "only accepts official",
        );
    }
});
