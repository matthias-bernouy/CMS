import { expect, test } from "bun:test";
import {
    parseStoredSourceSelections,
    parseSourceSelectionStateHead,
    sourceSelectionReference,
} from "@bernouy/ulvia-sources/runtime";
import { selectionFixture, scope, grants } from "./fixture";

test("native persisted selection models require complete current fields and exact review coordinates", async () => {
    const f = await selectionFixture();
    await f.add("example/notes");
    const state = {
        format: "ulvia-source-selections/v1",
        ...scope,
        revision: 1,
        selections: f.selections,
        grants,
        review: {
            planDigest: `sha256:${"a".repeat(64)}`,
            installations: [
                { reference: sourceSelectionReference(f.selections[0]!), authorityDigest: `sha256:${"b".repeat(64)}` },
            ],
        },
        updatedAt: "2026-12-12T00:00:00Z",
    };
    expect(parseStoredSourceSelections(scope, state)).toEqual(state);
    expect(Object.isFrozen(parseStoredSourceSelections(scope, state).review.installations)).toBe(true);
    for (const field of Object.keys(state)) {
        const value = { ...state };
        Reflect.deleteProperty(value, field);
        expect(() => parseStoredSourceSelections(scope, value), field).toThrow();
    }
    for (const patch of [
        { format: "ulvia-contract-selections/v1" },
        { instanceId: "foreign" },
        { siteId: "foreign" },
        { revision: 0 },
        { updatedAt: "yesterday" },
        { unknown: true },
        { selections: [{ ...f.selections[0], contractId: "example/notes" }] },
        { review: { ...state.review, installations: [] } },
        {
            review: {
                ...state.review,
                installations: [
                    {
                        reference: { ...state.review.installations[0]!.reference, sourceId: "example/other" },
                        authorityDigest: `sha256:${"b".repeat(64)}`,
                    },
                ],
            },
        },
    ]) {
        expect(() => parseStoredSourceSelections(scope, { ...state, ...patch })).toThrow();
    }
    const head = { ...scope, revision: 1, stateDigest: `sha256:${"c".repeat(64)}` };
    expect(parseSourceSelectionStateHead(scope, head)).toEqual(head);
    for (const field of Object.keys(head)) {
        const value = { ...head };
        Reflect.deleteProperty(value, field);
        expect(() => parseSourceSelectionStateHead(scope, value)).toThrow();
    }
    expect(() => parseSourceSelectionStateHead(scope, { ...head, stateDigest: "invalid" })).toThrow();
});

test("state/head parsing refuses accessors before executing caller code", () => {
    const expected = { ...scope };
    const value = {
        ...scope,
        revision: 1,
        get stateDigest() {
            expected.instanceId = "mutated-by-caller";
            return `sha256:${"a".repeat(64)}`;
        },
    };
    expect(() => parseSourceSelectionStateHead(expected, value)).toThrow("enumerable data properties");
    expect(expected.instanceId).toBe(scope.instanceId);
});
