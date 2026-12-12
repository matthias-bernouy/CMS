import { expect, test } from "bun:test";
import { admitContractRelease } from "@bernouy/ulvia-sources/language";
import { CapabilityClientCatalogue } from "@bernouy/cms-gateway/client";

const context = { siteId: "site", actor: { kind: "administrator" as const, subjectId: "owner" } };
async function release(version: string) {
    return admitContractRelease({
        kind: "contract",
        protocol: "ulvia-provider/v1",
        schemaDialect: "ulvia-schema/v1",
        contractId: "example/catalog",
        name: "Catalogue",
        version,
        publisherId: "example",
        capabilities: Array.from({ length: 65 }, (_, index) => ({
            id: `item.read${index}`,
            description: `Read item ${index}`,
            access: "admin",
            behavior: { effect: "query", execution: "sync", sensitive: false },
            input: { type: "object", properties: {}, required: [] },
            output: { type: "null" },
            errors: [],
            bindings: [
                {
                    id: "http",
                    transport: "http",
                    method: "GET",
                    path: `/items/${index}`,
                    input: {},
                    response: { successStatuses: [200], contentTypes: ["application/json"], errorStatuses: {} },
                },
            ],
        })),
    });
}

test("HTTP discovery paginates without repeating schemas and fences stale or differently filtered cursors", async () => {
    let current = await release("1.0.0");
    let reads = 0;
    const catalogue = new CapabilityClientCatalogue({
        contracts: async () => {
            reads++;
            return [current];
        },
    });
    const first = await catalogue.read({ limit: 50 }, context);
    expect(first.items).toHaveLength(50);
    expect(first.items.every((item) => !item.definitionJson)).toBe(true);
    const next = await catalogue.read({ cursor: first.nextCursor! }, context);
    expect(next.items).toHaveLength(15);
    expect(new Set([...first.items, ...next.items].map(({ id }) => id)).size).toBe(65);
    expect(next.nextCursor).toBeNull();
    const detail = await catalogue.read({ contractId: "example/catalog", capabilityId: "item.read1" }, context);
    expect(JSON.parse(detail.items[0]!.definitionJson!).input.type).toBe("object");
    await expect(catalogue.read({ query: "different", cursor: first.nextCursor! }, context)).rejects.toMatchObject({
        code: "revision_conflict",
    });
    current = await release("1.1.0");
    await expect(catalogue.read({ cursor: first.nextCursor! }, context)).rejects.toMatchObject({
        code: "revision_conflict",
    });
    expect(reads).toBe(5);
});

test("combined discovery returns bounded input signatures only for the selected page", async () => {
    const admitted = await release("1.0.0");
    let inputReads = 0;
    const current = {
        ...admitted,
        release: {
            ...admitted.release,
            capabilities: admitted.release.capabilities.map((capability) => ({
                ...capability,
                get input() {
                    inputReads++;
                    return capability.input;
                },
            })),
        },
    };
    const catalogue = new CapabilityClientCatalogue({ contracts: async () => [current] });
    const page = await catalogue.read({ includeInput: true }, context);
    expect(page.items).toHaveLength(3);
    expect(page.items.every((item) => item.input?.type === "object" && !item.definitionJson)).toBe(true);
    expect(inputReads).toBe(3);
    await expect(catalogue.read({ includeInput: true, limit: 6 }, context)).rejects.toMatchObject({
        code: "invalid_input",
    });
    await expect(catalogue.read({ cursor: page.nextCursor!, limit: 3 }, context)).rejects.toMatchObject({
        code: "revision_conflict",
    });
    const large = {
        ...admitted,
        release: {
            ...admitted.release,
            capabilities: [
                {
                    ...admitted.release.capabilities[0]!,
                    input: {
                        type: "object" as const,
                        properties: Object.fromEntries(
                            Array.from({ length: 32 }, (_, i) => [
                                `field${i}`,
                                { type: "string" as const, description: "x".repeat(500) },
                            ]),
                        ),
                        required: [],
                    },
                },
            ],
        },
    };
    const omitted = await new CapabilityClientCatalogue({ contracts: async () => [large] }).read(
        { includeInput: true, limit: 1 },
        context,
    );
    expect(omitted.items[0]?.inputSchemaOmitted).toBe(true);
    expect(omitted.items[0]?.input).toBeUndefined();
});

test("schema-aware discovery ranks list-shaped queries and exposes actual nested result fields", async () => {
    const admitted = await release("1.0.0");
    const make = (id: string, array: boolean) => ({
        ...admitted.release.capabilities[0]!,
        id,
        output: array
            ? {
                  type: "object" as const,
                  properties: {
                      items: {
                          type: "array" as const,
                          items: {
                              type: "object" as const,
                              properties: { visibility: { type: "string" as const, enum: ["private", "public"] } },
                              required: ["visibility"],
                          },
                      },
                  },
                  required: ["items"],
              }
            : { type: "null" as const },
    });
    const current = {
        ...admitted,
        release: {
            ...admitted.release,
            contractId: "example/files",
            capabilities: [make("files.list", true), make("workspace.delete", false), make("workspace.get", true)],
        },
    };
    const catalogue = new CapabilityClientCatalogue({ contracts: async () => [current] });
    const page = await catalogue.read({ query: "list workspace files", includeInput: true }, context);
    expect(page.items[0]?.id).toBe("workspace.get");
    expect(page.items[0]?.outputShape).toMatchObject({
        properties: {
            items: { items: { properties: { visibility: { type: "string", enum: ["private", "public"] } } } },
        },
    });
    expect(JSON.stringify(page)).not.toContain('"public":');
    const exact = await catalogue.read({ contractId: "example/files", capabilityId: "workspace.get" }, context);
    expect(exact.items[0]?.outputShape).toEqual(page.items[0]?.outputShape);
});
