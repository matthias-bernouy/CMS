import { expect, test } from "bun:test";
import { taskAllows, validateTaskGrants } from "@bernouy/agents";
test("task grants constrain the exact capability, resource and fields without granting publication", () => {
    const grants = validateTaskGrants([
        {
            contractId: "ulvia/cms.content",
            capabilityId: "pages.update",
            allowedInputKeys: ["id", "expectedRevision", "description"],
            inputEqualsJson: '{"id":"page-a"}',
        },
    ]);
    const input = { id: "page-a", expectedRevision: 7, description: "Authorized draft change" };
    expect(taskAllows(grants, "ulvia/cms.content", "pages.update", input)).toBe(true);
    expect(taskAllows(grants, "ulvia/cms.content", "pages.update", { ...input, id: "page-b" })).toBe(false);
    expect(taskAllows(grants, "ulvia/cms.content", "pages.update", { ...input, content: "Unexpected change" })).toBe(
        false,
    );
    expect(taskAllows(grants, "ulvia/cms.content", "pages.publish", input)).toBe(false);
    expect(taskAllows(grants, "other/content", "pages.update", input)).toBe(false);
    expect(taskAllows([], "ulvia/cms.content", "pages.update", input)).toBe(false);
});
test("invalid grants refuse wildcards, nested constraints and constraints outside permitted fields", () => {
    const grant = {
        contractId: "ulvia/cms.content",
        capabilityId: "pages.update",
        allowedInputKeys: ["id"],
        inputEqualsJson: "{}",
    };
    for (const invalid of [
        { ...grant, contractId: "*" },
        { ...grant, inputEqualsJson: '{"id":{"nested":true}}' },
        { ...grant, inputEqualsJson: '{"other":"page-a"}' },
        { ...grant, inputEqualsJson: "[]" },
        { ...grant, allowedInputKeys: ["id", "id"] },
    ]) {
        expect(() => validateTaskGrants([invalid])).toThrow();
    }
});
