import type { Db } from "mongodb";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { OfficialSourceStateSnapshot } from "../../interfaces";
import type { EventSourceProposal, EventTargetLocation } from "./interfaces";
import { eventSourceMapping } from "./target";
import { EventSourceJournal } from "./journal";
import { EVENT_SOURCE_TARGETS, eventLocationKey, eventSourcePlanDigest, parseEventSourcePlan } from "./plan";
import { scanEventTargets } from "./read";
import { inspectEventLocation, replaceEventTarget } from "./write";

/** Whole-realm read-only review precedes every metadata/credential write in the explicit offline transition. */
export async function prepareEventSourceTransition(
    db: Db,
    proposal: EventSourceProposal,
    snapshot: OfficialSourceStateSnapshot,
    assertMaintenance: () => Promise<void>,
    clock: () => string,
) {
    await assertMaintenance();
    eventSourceNow(clock);
    const mapping = eventSourceMapping(proposal, snapshot);
    const journal = new EventSourceJournal(db, proposal);
    const previous = await journal.read();
    if (
        previous &&
        (previous.plan.sourceSnapshotDigest !== proposal.expectedSnapshotDigest ||
            canonicalizeIJson(previous.plan.mapping) !== canonicalizeIJson(mapping))
    ) {
        throw new Error("SYSTEM_EVENT_SOURCE_INTENT_CONFLICT");
    }
    const locations: EventTargetLocation[] = [];
    if (!previous?.completed) {
        const retained = new Map(previous?.plan.locations.map((entry) => [eventLocationKey(entry), entry]) ?? []);
        for await (const current of scanEventTargets(db, proposal)) {
            if (!mapping || locations.length >= EVENT_SOURCE_TARGETS) {
                throw new Error("SYSTEM_EVENT_SOURCE_TARGET_UNREVIEWED");
            }
            const saved = retained.get(eventLocationKey(current.location));
            if (previous) {
                if (!saved || canonicalizeIJson(saved) !== canonicalizeIJson(current.location)) {
                    throw new Error("SYSTEM_EVENT_SOURCE_RECORD_CHANGED");
                }
                retained.delete(eventLocationKey(saved));
            }
            if (
                canonicalizeIJson(current.target) !== canonicalizeIJson(mapping.previous) &&
                (!previous || canonicalizeIJson(current.target) !== canonicalizeIJson(mapping.next))
            ) {
                throw new Error("SYSTEM_EVENT_SOURCE_TARGET_UNREVIEWED");
            }
            locations.push(current.location);
        }
        const now = eventSourceNow(clock);
        for (const missing of retained.values()) {
            if (missing.expiresAt === null || missing.expiresAt > now) {
                throw new Error("SYSTEM_EVENT_SOURCE_RECORD_CHANGED");
            }
        }
    }
    const plan =
        previous?.plan ??
        parseEventSourcePlan(proposal, {
            format: "ulvia-official-event-source-plan/v1",
            instanceId: proposal.instanceId,
            siteId: proposal.siteId,
            sourceSnapshotDigest: proposal.expectedSnapshotDigest,
            mapping,
            locations: locations.sort((a, b) => (eventLocationKey(a) < eventLocationKey(b) ? -1 : 1)),
        });
    await assertMaintenance();
    return { db, proposal, plan, digest: eventSourcePlanDigest(plan), journal, previous, assertMaintenance, clock };
}

/** Resume exact per-recipient CAS outcomes; never reset IDs, revisions, frozen membership, causation or receipt fingerprints. */
export async function applyEventSourceTransition(
    prepared: Awaited<ReturnType<typeof prepareEventSourceTransition>>,
    afterWrite?: (location: EventTargetLocation) => Promise<void>,
) {
    const { db, proposal, plan, journal, assertMaintenance, clock } = prepared;
    await assertMaintenance();
    eventSourceNow(clock);
    const stored = await journal.prepare(plan);
    if (stored.completed) {
        return;
    }
    for (const location of plan.locations) {
        await assertMaintenance();
        const now = eventSourceNow(clock);
        if (!plan.mapping) {
            throw new Error("SYSTEM_EVENT_SOURCE_PLAN_INVALID");
        }
        const state = await inspectEventLocation(db, proposal, location, plan.mapping, now);
        if (state === "previous") {
            await assertMaintenance();
            await replaceEventTarget(db, proposal, location, plan.mapping);
            await afterWrite?.(location);
        }
        await assertMaintenance();
        if ((await inspectEventLocation(db, proposal, location, plan.mapping, eventSourceNow(clock))) === "previous") {
            throw new Error("SYSTEM_EVENT_SOURCE_RECORD_CHANGED");
        }
    }
    await assertMaintenance();
    await journal.complete(stored.digest);
}

function eventSourceNow(clock: () => string) {
    const now = Date.parse(clock());
    if (!Number.isSafeInteger(now)) {
        throw new Error("SYSTEM_EVENT_SOURCE_CLOCK_INVALID");
    }
    return now;
}
