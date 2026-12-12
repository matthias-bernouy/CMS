import type { SourceScope, SourceSelectionCatalogue } from "@bernouy/ulvia-sources/runtime";
import { SourceInstallations } from "../../core/SourceInstallations";
import { InMemorySourceInstallationRecords } from "./records";

export class InMemorySourceInstallationStore extends SourceInstallations {
    constructor(
        scope: SourceScope,
        catalogue: SourceSelectionCatalogue,
        clock: () => string,
        records = new InMemorySourceInstallationRecords(),
    ) {
        super(scope, records, catalogue, clock);
    }
}
