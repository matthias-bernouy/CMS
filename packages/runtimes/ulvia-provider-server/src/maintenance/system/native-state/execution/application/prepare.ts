import { prepareEventSourceTransition } from "../events";
import { MongoSourceCatalogue } from "@bernouy/repository/sources/mongo";
import { MongoSourceInstallationStore, MongoSourceSelectionStore } from "@bernouy/repository/sources/runtime/mongo";
import { CatalogueSourceSelectionDependencies } from "@bernouy/repository/sources/runtime";
import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import { proposeOfficialSourceState } from "../../proposal";
import { MongoOfficialSourceStateJournal } from "../journal";
import { parseOfficialSourceStateProposal } from "../proposal-schema";
import { sourceStateApprovalTime } from "../intent";
import type { OfficialSourceStateIntent } from "../intent";
import type { OfficialSourceStateApplication } from "./interfaces";
import { inspectApplicationState } from "./inspect";
import { applicationState } from "./state";
import { prepareAccountSourceTransition } from "../accounts";

/** Read-only whole-realm preparation; no index creation, key generation or state repair. */
export async function prepareOfficialSourceState(options: OfficialSourceStateApplication) {
    const { db, endpoint, clock, assertMaintenance, readSnapshot } = options;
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
    const snapshot = deepFreeze(
        parseStrictJson(canonicalizeIJson(await readSnapshot(), 34), 4 * 1024 * 1024, 34),
    ) as Awaited<ReturnType<typeof readSnapshot>>;
    const fresh = await proposeOfficialSourceState(snapshot, artifacts, endpoint, now);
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
    const accounts = await prepareAccountSourceTransition(db, proposal, assertMaintenance);
    const events = await prepareEventSourceTransition(db, proposal, snapshot, assertMaintenance, clock);
    if (previous?.completed) {
        if (!events.previous?.completed) {
            throw new Error("SYSTEM_EVENT_SOURCE_COMPLETION_MISSING");
        }
        if (!accounts.previous?.completed) {
            throw new Error("SYSTEM_ACCOUNT_SOURCE_COMPLETION_MISSING");
        }
        return { kind: "completed" as const, stored: previous, accounts, events };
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
    return {
        kind: "prepared" as const,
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
        accounts,
        events,
    };
}
