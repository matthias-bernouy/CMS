import { expect, test } from "bun:test";
import { compactSignature } from "../../src/invocation/client/signature";
import type { CapabilityDefinition } from "@bernouy/ulvia-sources/language";
test("shape previews disclose truncation instead of fabricating complete result schemas", () => {
    const output = {
        type: "object",
        properties: Object.fromEntries(
            Array.from({ length: 40 }, (_, i) => [
                `field${i}`,
                { type: "string", enum: Array.from({ length: 20 }, (_, j) => String(j)) },
            ]),
        ),
    };
    const capability = { input: { type: "object", properties: {}, required: [] }, output } as CapabilityDefinition;
    const preview = compactSignature(capability, true);
    expect(preview.outputShape).toMatchObject({ type: "object", truncated: true });
    const properties = preview.outputShape!.properties as Record<string, any>;
    expect(Object.keys(properties)).toHaveLength(24);
    expect(properties.field0).toMatchObject({ type: "string", truncated: true });
    expect(properties.field0.enum).toBeUndefined();
    expect(Buffer.byteLength(JSON.stringify(preview))).toBeLessThan(8192);
});
