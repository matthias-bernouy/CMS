import { MongoSourceCatalogue } from "@bernouy/repository/sources/mongo";
import { MongoSourceInstallationStore, MongoSourceSelectionStore } from "@bernouy/repository/sources/runtime/mongo";
import { MongoSourceInstallationMigration } from "@bernouy/repository/sources/runtime/migration/mongo";
import { CatalogueSourceSelectionDependencies } from "@bernouy/repository/sources/runtime";
import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import { proposeOfficialSourceState } from "../../proposal";
import { MongoOfficialSourceStateJournal } from "../journal";
import { parseOfficialSourceStateProposal } from "../proposal-schema";
import { sourceStateApprovalTime } from "../intent";
import type { OfficialSourceStateIntent } from "../intent";
import type { OfficialSourceStateApplication } from "./interfaces";
import { ensureMigrationCredentials } from "./credentials";
import { inspectApplicationState } from "./inspect";
import { applicationState } from "./state";

/** Offline current-state application only. Does not create observations, open traffic or rewrite completed successor state. */
export async function applyOfficialSourceState(options: OfficialSourceStateApplication) {
    const { db, endpoint, clock, assertMaintenance, readSnapshot, progress } = options;
    const artifacts = {
        ...options.artifacts,
        plan: deepFreeze(
            parseStrictJson(canonicalizeIJson(options.artifacts.plan), 512 * 1024, 16),
        ) as OfficialSourceStateApplication["artifacts"]["plan"],
        sources: Object.freeze([...options.artifacts.sources]),
    };
    const credentials = {
        state: options.credentials.state.bind(options.credentials),
        read: options.credentials.read.bind(options.credentials),
        create: options.credentials.create.bind(options.credentials),
    };
    const proposal = deepFreeze(
        parseOfficialSourceStateProposal(parseStrictJson(canonicalizeIJson(options.proposal, 40), 8 * 1024 * 1024, 40)),
    );
    const now = sourceStateApprovalTime(clock());
    const scope = Object.freeze({ instanceId: proposal.instanceId, siteId: proposal.siteId });
    await assertMaintenance();
    const fresh = await proposeOfficialSourceState(await readSnapshot(), artifacts, endpoint, now);
    if (canonicalizeIJson(fresh) !== canonicalizeIJson(proposal)) {
        throw new Error("SYSTEM_SOURCE_STATE_PROPOSAL_CHANGED");
    }
    const journal = new MongoOfficialSourceStateJournal(db, scope, () => now);
    const previous = await journal.read();
    if (previous && canonicalizeIJson(previous.intent.proposal) !== canonicalizeIJson(proposal)) {
        throw new Error("SYSTEM_SOURCE_STATE_INTENT_CONFLICT");
    }
    if (previous && Date.parse(previous.intent.approvedAt) > Date.parse(now)) {
        throw new Error("SYSTEM_SOURCE_STATE_CLOCK_PREDATES_INTENT");
    }
    if (previous?.completed) {
        return previous;
    }
    const intent: OfficialSourceStateIntent = previous?.intent ?? {
        format: "ulvia-official-source-state-intent/v1",
        instanceId: proposal.instanceId,
        siteId: proposal.siteId,
        proposal,
        approvedAt: now,
        approvedBy: "operator:source-state-v1",
    };
    const sources = new MongoSourceCatalogue(db);
    const catalogue = {
        get: sources.get.bind(sources),
        isSelectable: async (id: string, version: string) => Boolean(await sources.get(id, version)),
    };
    const expected = await applicationState(intent, catalogue);
    const installations = new MongoSourceInstallationStore(db, scope, catalogue, clock);
    const selections = new MongoSourceSelectionStore(
        db,
        scope,
        new CatalogueSourceSelectionDependencies(catalogue, installations),
        () => intent.approvedAt,
    );
    const selected = await selections.get(scope);
    if (selected && (!previous || canonicalizeIJson(selected) !== canonicalizeIJson(expected.state))) {
        throw new Error("SYSTEM_SOURCE_STATE_SELECTION_CONFLICT");
    }
    await inspectApplicationState(installations, credentials, expected, selected, Boolean(previous), intent.approvedAt);
    await assertMaintenance();
    const stored = await journal.prepare(proposal);
    if (stored.intent.approvedAt !== intent.approvedAt) {
        throw new Error("SYSTEM_SOURCE_STATE_CONCURRENT_APPLICATION");
    }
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
    await assertMaintenance();
    await journal.complete(stored.digest);
    return (await journal.read())!;
}
