import type { Db } from "mongodb";
import type { SourceScope, SourceSelectionCatalogue } from "@bernouy/ulvia-sources/runtime";
import { SourceInstallations } from "../../core/SourceInstallations";
import { MongoSourceInstallationRecords } from "./records";

export class MongoSourceInstallationStore extends SourceInstallations {
    private readonly storage;
    constructor(db: Db, scope: SourceScope, catalogue: SourceSelectionCatalogue, clock: () => string) {
        const storage = new MongoSourceInstallationRecords(db);
        super(scope, storage, catalogue, clock);
        this.storage = storage;
    }
    init() {
        return this.storage.init();
    }
}
