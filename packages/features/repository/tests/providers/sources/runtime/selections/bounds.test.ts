import { expect, test } from "bun:test";
import { CatalogueSourceSelectionDependencies, SourceInstallations } from "@bernouy/repository/sources/runtime";
import { installationRecord } from "repository/repository/sources/runtime/core/state";
import { installationFixture } from "../installations/fixture";
import { grants } from "./fixture";

test("selected installation capture stops at its byte budget with four bounded records in flight", async () => {
    const f = await installationFixture();
    const selections = [];
    for (let index = 0; index < 20; index++) {
        const source = { ...f.report.source, sourceId: `example/source-${index.toString().padStart(2, "0")}` };
        await f.records.insert(
            await installationRecord(
                {
                    ...f.installation,
                    approval: { ...f.installation.approval, source },
                    configuration: { payload: "x".repeat(470_000) },
                },
                1,
            ),
        );
        selections.push({ ...f.scope, ...source, installationId: f.installation.id });
    }
    let records = 0;
    const read = f.store.get.bind(f.store);
    f.store.get = (reference) => {
        records++;
        return read(reference);
    };
    const dependencies = new CatalogueSourceSelectionDependencies(f.catalogue, f.store);
    await expect(dependencies.capture(selections, grants)).rejects.toThrow("4 MiB");
    expect(records).toBe(12);
    expect(f.reads).toEqual([]);
    expect((await f.store.page({ limit: 1 })).items).toHaveLength(1);
});

test("malformed authority metadata cannot create a partial approval snapshot", async () => {
    const f = await installationFixture();
    const states = [
        [],
        [{ reference: f.reference, authorityDigest: "invalid" }],
        [{ reference: { ...f.reference, siteId: "foreign" }, authorityDigest: null }],
        [{ reference: f.reference }],
    ];
    for (const state of states) {
        const store = new SourceInstallations(
            f.scope,
            {
                authorityState: async () => state as never,
                get: async () => {
                    throw new Error("unexpected body read");
                },
                insert: async () => {
                    throw new Error("unexpected write");
                },
                replace: async () => {
                    throw new Error("unexpected write");
                },
                page: async () => ({ items: [] }),
            },
            f.catalogue,
            f.clock,
        );
        await expect(store.authorityState([f.reference])).rejects.toThrow();
    }
    expect(f.reads).toEqual([]);
});
