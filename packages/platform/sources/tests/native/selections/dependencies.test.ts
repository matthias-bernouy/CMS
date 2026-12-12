import { expect, test } from "bun:test";
import { planSourceSelections } from "@bernouy/ulvia-sources/runtime";
import { scope, selectionFixture } from "./fixture";

const requires = (sourceId: string, optional = false) => [
    { sourceId, capabilityId: "notes.available", versionRange: "^1.0.0", optional },
];

test("optional dependencies may be absent but present incompatible targets refuse; self aliases remain exact", async () => {
    const f = await selectionFixture();
    await f.add("example/consumer", { requires: requires("example/target", true) });
    const absent = await planSourceSelections(scope, f.selections, f.context);
    expect(absent.dependencies[0]?.present).toBe(false);
    expect(absent.authority.machine).toEqual([]);
    await f.add("example/target", { version: "2.0.0" });
    await expect(planSourceSelections(scope, f.selections, f.context)).rejects.toThrow("capability dependency");
    const self = await selectionFixture();
    await self.add("example/self", { requires: requires("example/self") });
    expect((await planSourceSelections(scope, self.selections, self.context)).authority.machine).toHaveLength(1);
    const required = await selectionFixture();
    await required.add("example/required", { requires: requires("example/missing") });
    await expect(planSourceSelections(scope, required.selections, required.context)).rejects.toThrow(
        "capability dependency",
    );
});

test("dependency cycles and long DAG paths refuse even when a shared tail was visited earlier", async () => {
    const cycle = await selectionFixture();
    await cycle.add("example/first", { requires: requires("example/second") });
    await cycle.add("example/second", { requires: requires("example/first") });
    await expect(planSourceSelections(scope, cycle.selections, cycle.context)).rejects.toThrow("cyclic");
    for (const length of [8, 9]) {
        const f = await selectionFixture();
        for (let index = 0; index < length; index++) {
            await f.add(`example/node${index}`, {
                requires: index === length - 1 ? [] : requires(`example/node${index + 1}`),
            });
        }
        await f.add("example/aaa", { requires: requires(`example/node${length - 1}`) });
        const result = planSourceSelections(scope, f.selections, f.context);
        if (length === 8) {
            expect((await result).structurallyValid).toBe(true);
        } else {
            await expect(result).rejects.toThrow("depth bound");
        }
    }
});

test("an inherited dependency range uses the requested parent's exact version rather than the concrete Source version", async () => {
    const f = await selectionFixture();
    const parent = await f.add("example/base", { version: "2.0.0" }, false);
    await f.add("example/implementation", {
        capabilities: [],
        extends: {
            sourceId: parent.release.sourceId,
            version: parent.release.version,
            digest: parent.digest,
        },
    });
    await f.add("example/consumer", { requires: [{ ...requires("example/base")[0]!, versionRange: "^2.0.0" }] });
    const plan = await planSourceSelections(scope, f.selections, f.context);
    const target = plan.authority.capabilities[plan.authority.machine[0]!.target]!;
    expect(target.requested.version).toBe("2.0.0");
    expect(target.source.version).toBe("1.0.0");
});
