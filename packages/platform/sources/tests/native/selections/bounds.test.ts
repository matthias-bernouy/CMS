import { expect, test } from "bun:test";
import { planSourceSelections } from "@bernouy/ulvia-sources/runtime";
import { sourceFixture } from "../../fixture";
import { scope, selectionFixture } from "./fixture";

test("Source metadata budget stops before reading the rest of a valid large inventory", async () => {
    const f = await selectionFixture();
    const cap = (await sourceFixture()).capabilities[0]!;
    const output = {
        type: "string",
        maxLength: 4096,
        enum: Array.from({ length: 128 }, (_, index) => `${index}${"x".repeat(4090)}`),
    };
    for (let index = 0; index < 70; index++) {
        await f.add(`example/large${index}`, { capabilities: [{ ...cap, output }] });
    }
    await expect(planSourceSelections(scope, f.selections, f.context)).rejects.toThrow("32 MiB");
    expect(f.reads.length).toBeLessThan(70);
}, 20_000);

test("delegation refuses both large successful expansions and excessive no-match comparisons", async () => {
    const cap = (await sourceFixture()).capabilities[0]!;
    const capabilities = Array.from({ length: 128 }, (_, index) => ({
        ...cap,
        id: `notes.cap${index}`,
        bindings: cap.bindings.map((binding) => ({ ...binding, path: `/cap${index}` })),
    }));
    const expanded = await selectionFixture();
    await expanded.add("example/expanded", {
        capabilities,
        delegation: { sources: ["*"], allow: [{ sourceId: "*", capabilityId: "*", effect: "*" }] },
    });
    await expect(planSourceSelections(scope, expanded.selections, expanded.context)).rejects.toThrow(
        "expansion exceeds",
    );
    const empty = await selectionFixture();
    for (let index = 0; index < 5; index++) {
        await empty.add(`example/empty${index}`, {
            capabilities,
            delegation: { sources: ["*"], allow: [{ sourceId: "example/absent", capabilityId: "*", effect: "*" }] },
        });
    }
    await expect(planSourceSelections(scope, empty.selections, empty.context)).rejects.toThrow("comparison budget");
});

test("selection and installation count bounds refuse before metadata reads", async () => {
    const f = await selectionFixture();
    await f.add("example/notes");
    await expect(planSourceSelections(scope, Array(129).fill(f.selections[0]), f.context)).rejects.toThrow("count");
    await expect(
        planSourceSelections(scope, f.selections, {
            ...f.context,
            installations: Array(257).fill(f.installations[0]!),
        }),
    ).rejects.toThrow("count");
    expect(f.reads).toEqual([]);
});
