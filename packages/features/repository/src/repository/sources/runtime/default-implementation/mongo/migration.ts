import type { Db } from "mongodb";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import { SourceInstallationMigration } from "../../migration/installations";
import { MongoSourceInstallationRecords } from "./records";

export class MongoSourceInstallationMigration extends SourceInstallationMigration {
    readonly #records;
    constructor(db: Db, scope: SourceScope, clock: () => string) {
        const records = new MongoSourceInstallationRecords(db);
        super(scope, records, clock);
        this.#records = records;
    }
    init() {
        return this.#records.init();
    }
}
