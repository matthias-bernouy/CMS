import { applyEventSourceTransition } from "../events";
import { MongoSourceInstallationMigration } from "@bernouy/repository/sources/runtime/migration/mongo";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { OfficialSourceStateApplication } from "./interfaces";
import { ensureMigrationCredentials } from "./credentials";
import { inspectApplicationState } from "./inspect";
import { prepareOfficialSourceState } from "./prepare";
import { applyAccountSourceTransition } from "../accounts";

/** Offline current-state application only. Does not create observations, open traffic or rewrite completed successor state. */
export async function applyOfficialSourceState(options: OfficialSourceStateApplication) {
    const progress = options.progress;
    const prepared = await prepareOfficialSourceState(options);
    if (prepared.kind === "completed") {
        await applyAccountSourceTransition(prepared.accounts);
        await applyEventSourceTransition(prepared.events);
        return prepared.stored;
    }
    const {
        db,
        scope,
        clock,
        assertMaintenance,
        proposal,
        journal,
        intent,
        catalogue,
        expected,
        installations,
        selections,
        selected,
        credentials,
    } = prepared;
    await assertMaintenance();
    const stored = await journal.prepare(proposal);
    if (stored.intent.approvedAt !== intent.approvedAt) {
        throw new Error("SYSTEM_SOURCE_STATE_CONCURRENT_APPLICATION");
    }
    await prepared.accounts.journal.prepare(prepared.accounts.plan);
    await prepared.events.journal.prepare(prepared.events.plan);
    const migration = new MongoSourceInstallationMigration(db, scope, clock);
    await migration.init();
    if (!selected) {
        for (const installation of expected.installations) {
            const sourceId = installation.approval.source.sourceId;
            await ensureMigrationCredentials(credentials, installation, assertMaintenance);
            await progress?.("credentials", sourceId);
            await assertMaintenance();
            const source = await catalogue.get(sourceId, installation.approval.source.version);
            await migration.adopt(installation, source!);
            await progress?.("installation", sourceId);
        }
        await assertMaintenance();
        const committed = await selections.replace(scope, proposal.selections, 0, proposal.grants);
        if (canonicalizeIJson(committed.state) !== canonicalizeIJson(expected.state)) {
            throw new Error("SYSTEM_SOURCE_STATE_SELECTION_MISMATCH");
        }
        await progress?.("selections");
    }
    await assertMaintenance();
    const final = await selections.get(scope);
    if (!final || canonicalizeIJson(final) !== canonicalizeIJson(expected.state)) {
        throw new Error("SYSTEM_SOURCE_STATE_SELECTION_CONFLICT");
    }
    await inspectApplicationState(installations, credentials, expected, final, true, intent.approvedAt);
    await applyAccountSourceTransition(prepared.accounts, async () => progress?.("account-bindings"));
    await applyEventSourceTransition(prepared.events, async () => progress?.("event-targets"));
    await assertMaintenance();
    await journal.complete(stored.digest);
    return (await journal.read())!;
}
