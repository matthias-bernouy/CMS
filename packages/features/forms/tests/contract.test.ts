import { expect, test } from "bun:test";
import { compileContract } from "@bernouy/ulvia-sdk/build";
import { formsFeature } from "../src/feature";
import { fields, answers } from "./fixtures";
import { validateAnswers, validateFields } from "../src/core/validation";
import { validRequest } from "../src/core/inputBounds";
import { formsMigrationRetirement, formsMigrationContracts } from "@bernouy/forms/migration/mongo";

test("all eleven field kinds have closed typed answers with no coercion", () => {
    expect(fields).toHaveLength(11);
    expect(() => validateFields(fields)).not.toThrow();
    expect(() => validateAnswers(fields, answers)).not.toThrow();
    for (const value of [
        [{ fieldId: "number", kind: "number", number: "0" }],
        [{ fieldId: "checkbox", kind: "checkbox", boolean: "false" }],
        [{ fieldId: "email", kind: "email", text: "invalid" }],
        [{ fieldId: "consent", kind: "consent", boolean: false }],
        [{ fieldId: "text", kind: "text", text: "hello", number: 0 }],
        [{ fieldId: "single", kind: "single-choice", optionIds: ["foreign"] }],
    ]) {
        expect(() => validateAnswers(fields, value)).toThrow();
    }
    expect(() => validateFields([...fields, fields[0]])).toThrow();
    expect(validRequest({ value: "\ud800" })).toBe(false);
    expect(validRequest({ value: "x".repeat(65536) })).toBe(false);
});

test("the feature compiles to business capabilities and the two standard HTTP schema queries", async () => {
    const compiled = await compileContract(formsFeature);
    expect(compiled.release.contractId).toBe("ulvia/cms.forms");
    expect(compiled.release.capabilities).toHaveLength(16);
    expect(compiled.release.capabilities.filter((capability) => capability.access === "admin")).toHaveLength(13);
    for (const capability of compiled.release.capabilities.filter(
        (item) =>
            item.access === "admin" &&
            !["forms.describe-submission", "forms.list-submission-sources"].includes(item.id),
    )) {
        expect(capability.bindings.length).toBeGreaterThan(0);
        expect(capability.bindings.every((binding) => binding.transport === "http")).toBe(true);
    }
});

test("the explicit Forms retirement recipe accepts the reviewed native target and refuses another family or release", async () => {
    const { release } = await compileContract(formsFeature);
    const { bridge } = await formsMigrationRetirement(release);
    expect(bridge.release.version).toBe("1.2.0");
    expect(bridge.release.capabilities.filter(({ deprecation }) => deprecation?.retirement)).not.toHaveLength(0);
    await expect(formsMigrationRetirement({ ...release, version: "3.0.2" })).rejects.toThrow("exact target");
    await expect(formsMigrationRetirement({ ...release, contractId: "test/forms" })).rejects.toThrow("exact target");
});

test("native Forms preserves the declaration identity used by retained Forms 1.1 Event intents and proofs", async () => {
    const previous = (await formsMigrationContracts()).find(({ release }) => release.version === "1.1.0")!;
    const current = await compileContract(formsFeature);
    const before = previous.release.events!.find(({ id }) => id === "submission.created")!;
    const after = current.release.events!.find(({ id }) => id === before.id)!;
    for (const field of ["id", "schema", "sensitive", "filterKeys"] as const) {
        expect(after[field]).toEqual(before[field]);
    }
});
