import {
    CatalogueSourceSelectionDependencies,
    InMemorySourceSelectionStore,
} from "@bernouy/repository/sources/runtime";
import { InMemorySourceSelectionRecords } from "repository/repository/sources/runtime/default-implementation/memory/selections";
import { installationFixture } from "../installations/fixture";

export const grants = { default: "allow-selected" as const, denied: [] };
export async function selectionFixture() {
    const f = await installationFixture();
    await f.store.approve(f.command);
    const selections = [{ ...f.scope, ...f.report.source, installationId: f.installation.id }];
    const dependencies = new CatalogueSourceSelectionDependencies(f.catalogue, f.store);
    const records = new InMemorySourceSelectionRecords();
    return {
        ...f,
        selections,
        dependencies,
        records,
        selectionStore: new InMemorySourceSelectionStore(f.scope, dependencies, f.clock, records),
    };
}
