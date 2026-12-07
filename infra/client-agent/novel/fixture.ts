import { clientFixture } from "../../../tests/integration/client-sdk/fixture";
export async function createNovelFixture() {
    const nonce = "n" + crypto.randomUUID().replaceAll("-", "").slice(0, 12);
    const target = {
        contractId: `benchmark/novel-${nonce}`,
        capabilityId: `labels.echo-${nonce}`,
        field: `label_${nonce}`,
        label: `Invitation-${crypto.randomUUID().slice(0, 8)}`,
    };
    const fixture = await clientFixture({
        contractId: target.contractId,
        capabilityId: target.capabilityId,
        description:
            "Echo the supplied invitation label. The required input property is defined in this capability's schema.",
        input: {
            type: "object",
            properties: { [target.field]: { type: "string", maxLength: 50 } },
            required: [target.field],
        },
        echoInput: target.field,
        bindings: [
            {
                id: "http",
                transport: "http",
                method: "QUERY",
                path: `/novel/${nonce}`,
                input: { body: true },
                response: {
                    successStatuses: [200],
                    contentTypes: ["application/json"],
                    errorStatuses: { NOT_FOUND: 404 },
                },
            },
            { id: "mcp", transport: "mcp" },
        ],
    });
    return { fixture, target };
}
