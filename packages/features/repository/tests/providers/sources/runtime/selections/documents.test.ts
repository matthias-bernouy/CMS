import { expect, test } from "bun:test";
import {
    sourceSelectionDocument,
    readSourceSelectionDocument,
} from "repository/repository/sources/runtime/core/selections/state";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { selectionFixture, grants } from "./fixture";

test("native selection readers refuse missing fields, old coordinates and mismatched review evidence", async () => {
    const f = await selectionFixture();
    const { state } = await f.selectionStore.replace(f.scope, f.selections, 0, grants);
    const document = sourceSelectionDocument(state);
    expect(readSourceSelectionDocument(f.scope, document)).toEqual(state);
    for (const fields of [
        { revision: 2 },
        { bytes: document.bytes + 1 },
        { bytes: 0 },
        { instanceId: "foreign" },
        { _id: "foreign" },
    ]) {
        expect(() => readSourceSelectionDocument(f.scope, { ...document, ...fields })).toThrow();
    }
    const corruptions = [
        (row: Record<string, any>) => {
            delete row.grants;
        },
        (row: Record<string, any>) => {
            delete row.review;
        },
        (row: Record<string, any>) => {
            row.format = "ulvia-contract-selections/v1";
        },
        (row: Record<string, any>) => {
            row.selections[0].contractId = "example/notes";
        },
        (row: Record<string, any>) => {
            row.review.installations = [];
        },
        (row: Record<string, any>) => {
            row.review.installations[0].reference.sourceId = "example/foreign";
        },
        (row: Record<string, any>) => {
            row.review.installations[0].authorityDigest = "invalid";
        },
        (row: Record<string, any>) => {
            row.review.planDigest = "invalid";
        },
        (row: Record<string, any>) => {
            row.updatedAt = "yesterday";
        },
        (row: Record<string, any>) => {
            row.unknown = true;
        },
    ];
    for (const corrupt of corruptions) {
        const row = JSON.parse(document.canonicalJson);
        corrupt(row);
        const canonicalJson = canonicalizeIJson(row);
        expect(() =>
            readSourceSelectionDocument(f.scope, {
                ...document,
                canonicalJson,
                bytes: Buffer.byteLength(canonicalJson),
            }),
        ).toThrow();
    }
    expect(await f.selectionStore.get(f.scope)).toEqual(state);
});
