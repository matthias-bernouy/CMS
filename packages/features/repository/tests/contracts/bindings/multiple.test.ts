import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { admitContractRelease, verifyStoredContractReleaseJson } from "@bernouy/ulvia-sources/language";
import { compareContractReleases } from "@bernouy/ulvia-sources/language/compatibility";
import { capabilityBindings } from "@bernouy/ulvia-sources/language/bindings";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { capabilityDocument, contractDocument } from "../../../../../platform/sources/tests/language/support/fixtures";

function document(bindings: unknown) {
    const capability = capabilityDocument();
    return contractDocument({ capabilities: [{ ...capability, bindings }] });
}
const mcp = {
    id: "agent",
    transport: "mcp",
    tool: { name: "send_email", title: "Send email", description: "Send a prepared transactional message." },
};

test("MCP-only contracts admit without any HTTP execution plan and retain binding metadata", async () => {
    const admitted = await admitContractRelease(document([mcp]));
    expect(admitted.bindings).toEqual([]);
    expect(admitted.release.capabilities[0]?.bindings).toEqual([mcp]);
    expect(Object.isFrozen(admitted.release.capabilities[0]?.bindings?.[0])).toBe(true);
    expect((await verifyStoredContractReleaseJson(admitted.canonicalJson, admitted.digest)).digest).toBe(
        admitted.digest,
    );
});

test("multiple HTTP aliases and explicit MCP exposure compile independently", async () => {
    const http = (capabilityDocument().bindings as Record<string, unknown>[])[0] as Record<string, unknown>;
    const admitted = await admitContractRelease(
        document([{ ...http, id: "rest" }, { ...http, id: "alias", path: "/v2/messages" }, mcp]),
    );
    expect(admitted.bindings.map(({ bindingId, binding }) => [bindingId, binding.path])).toEqual([
        ["rest", "/v1/messages"],
        ["alias", "/v2/messages"],
    ]);
    expect(capabilityBindings(admitted.release.capabilities[0]!)).toHaveLength(3);
});

test("binding declarations reject ambiguous IDs, routes, names and unsupported configuration", async () => {
    const http = (capabilityDocument().bindings as Record<string, unknown>[])[0] as Record<string, unknown>;
    const invalid = [
        [],
        Array.from({ length: 17 }, (_, id) => ({ ...mcp, id: `b${id}` })),
        [mcp, mcp],
        [{ ...mcp, id: "bad id" }],
        [{ id: "socket", transport: "ws" }],
        [{ ...mcp, skills: [] }],
        [{ ...mcp, tool: { name: "bad name" } }],
        [
            { ...http, id: "a" },
            { ...http, id: "b" },
        ],
        [
            { ...mcp, id: "first" },
            { ...mcp, id: "second" },
        ],
    ];
    for (const bindings of invalid) {
        await expect(admitContractRelease(document(bindings))).rejects.toThrow();
    }
    const both = { ...capabilityDocument({ bindings: [mcp] }), binding: http };
    await expect(admitContractRelease(contractDocument({ capabilities: [both] }))).rejects.toThrow("unknown property");
    await expect(admitContractRelease(document([{ ...mcp, tool: { resources: [] } }]))).rejects.toThrow();
});

test("only bindings arrays are accepted in the fresh v1 format", async () => {
    const current = await admitContractRelease(contractDocument());
    const bytes = canonicalizeIJson(current.release);
    expect(current.digest).toBe(`sha256:${createHash("sha256").update(bytes).digest("hex")}`);
    expect((await verifyStoredContractReleaseJson(bytes, current.digest)).canonicalJson).toBe(bytes);
    const legacy = capabilityDocument();
    legacy.binding = (legacy.bindings as unknown[])[0];
    delete legacy.bindings;
    await expect(admitContractRelease(contractDocument({ capabilities: [legacy] }))).rejects.toThrow(
        'unknown property "binding"',
    );
});

test("removing or renaming an MCP exposure requires a major version", async () => {
    const previous = await admitContractRelease(document([mcp]));
    const renamed = await admitContractRelease({
        ...document([{ ...mcp, tool: { name: "send_email_v2" } }]),
        version: "0.2.0",
    });
    expect(compareContractReleases(previous.release, renamed.release)).toMatchObject({ requiredBump: "major" });
    const documented = await admitContractRelease({
        ...document([{ ...mcp, tool: { ...mcp.tool, description: "Improved guidance." } }]),
        version: "0.1.1",
    });
    expect(compareContractReleases(previous.release, documented.release)).toMatchObject({ requiredBump: "patch" });
});

test("MCP admission rejects nested, multiple and nullable binary inputs and browser session effects", async () => {
    for (const properties of [
        { a: { type: "binary", maxBytes: 8 }, b: { type: "binary", maxBytes: 8 } },
        { bytes: { type: "array", maxItems: 2, items: { type: "binary", maxBytes: 8 } } },
        { bytes: { type: "binary", maxBytes: 8, nullable: true } },
    ]) {
        const capability = capabilityDocument({
            input: { type: "object", properties, required: Object.keys(properties) },
        });
        await expect(
            admitContractRelease(contractDocument({ capabilities: [{ ...capability, bindings: [mcp] }] })),
        ).rejects.toThrow();
    }
    const capability = capabilityDocument({ responseEffects: ["session"] });
    await expect(
        admitContractRelease(contractDocument({ capabilities: [{ ...capability, bindings: [mcp] }] })),
    ).rejects.toThrow("browser response effects");
});
