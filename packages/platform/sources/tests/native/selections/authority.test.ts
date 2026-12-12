import { expect, test } from "bun:test";
import {
    planSourceSelections,
    parseSourceCapabilityGrants,
    sourceCapabilityGranted,
} from "@bernouy/ulvia-sources/runtime";
import { scope, selectionFixture } from "./fixture";

test("machine and delegated grants use exact aliases and honor owner, requested and concrete denials", async () => {
    const f = await selectionFixture();
    const parent = await f.add("example/base", {}, false);
    await f.add("example/implementation", {
        capabilities: [],
        extends: {
            sourceId: parent.release.sourceId,
            version: parent.release.version,
            digest: parent.digest,
        },
    });
    await f.add("example/consumer", {
        requires: [
            { sourceId: "example/base", capabilityId: "notes.available", versionRange: "^1.0.0", optional: false },
        ],
        delegation: {
            sources: ["notes.available"],
            allow: [{ sourceId: "example/base", capabilityId: "notes.available", effect: "query" }],
        },
    });
    const original = await planSourceSelections(scope, f.selections, f.context);
    expect(original.authority.machine).toHaveLength(1);
    expect(original.authority.delegated).toHaveLength(1);
    for (const sourceId of ["example/base", "example/implementation"]) {
        const grants = { default: "allow-selected" as const, denied: [{ sourceId, capabilityId: "notes.available" }] };
        const denied = await planSourceSelections(scope, f.selections, { ...f.context, grants });
        expect(denied.dependencies[0]?.present).toBe(true);
        expect(denied.authority.machine).toEqual([]);
        expect(denied.authority.delegated).toEqual([]);
        expect(denied.authority.capabilities.every((entry) => entry.source.sourceId !== "example/implementation")).toBe(
            true,
        );
    }
    const target = original.authority.capabilities[original.authority.machine[0]!.target]!;
    const policy = {
        default: "allow-selected" as const,
        denied: [{ sourceId: "example/base", capabilityId: "notes.available" }],
    };
    const captured = parseSourceCapabilityGrants(policy);
    policy.denied.length = 0;
    expect(sourceCapabilityGranted(captured, target)).toBe(false);
    expect(sourceCapabilityGranted(policy, target)).toBe(true);
    expect(() =>
        parseSourceCapabilityGrants({
            default: "allow-selected",
            denied: [{ contractId: "example/base", capabilityId: "notes.available" }],
        }),
    ).toThrow();
    expect(() =>
        parseSourceCapabilityGrants({ default: "allow-selected", denied: [captured.denied[0], captured.denied[0]] }),
    ).toThrow("Duplicate");
});

test("query origins cannot delegate commands and sensitivity filters retain their declared meaning", async () => {
    const f = await selectionFixture();
    const target = await f.add("example/target");
    const cap = target.release.capabilities[0]!;
    await f.add("example/command", {
        capabilities: [
            {
                ...cap,
                behavior: { effect: "command", execution: "sync", idempotency: "natural", sensitive: true },
                bindings: cap.bindings.map((binding) => ({ ...binding, method: "POST" })),
            },
        ],
    });
    await f.add("example/query", {
        delegation: { sources: ["*"], allow: [{ sourceId: "*", capabilityId: "*", effect: "*" }] },
    });
    const plan = await planSourceSelections(scope, f.selections, f.context);
    for (const pair of plan.authority.delegated) {
        expect(plan.authority.capabilities[pair.source]?.effect).toBe("query");
        expect(plan.authority.capabilities[pair.target]?.effect).toBe("query");
    }
    const commands = await selectionFixture();
    await commands.add("example/command", {
        capabilities: [
            {
                ...cap,
                behavior: { effect: "command", execution: "sync", idempotency: "natural", sensitive: true },
                bindings: cap.bindings.map((binding) => ({ ...binding, method: "POST" })),
            },
        ],
        delegation: { sources: ["*"], allow: [{ sourceId: "*", capabilityId: "*", effect: "*", sensitive: false }] },
    });
    expect((await planSourceSelections(scope, commands.selections, commands.context)).authority.delegated).toEqual([]);
});
