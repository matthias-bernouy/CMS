import type { Db } from "mongodb";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { AccountSourceProposal } from "./plan";
import { AccountSourceJournal } from "./journal";
import { accountSourcePlanDigest, planAccountSource } from "./plan";
import { accountSourceRecords } from "./records";

/** Read-only preflight: bind existing associations to the same reviewed physical official Templates data. */
export async function prepareAccountSourceTransition(
    db: Db,
    proposal: AccountSourceProposal,
    assertMaintenance: () => Promise<void>,
) {
    await assertMaintenance();
    const journal = new AccountSourceJournal(db, proposal);
    const previous = await journal.read();
    const records = accountSourceRecords(db);
    const before = previous ? previous.plan.before : await records.read();
    const plan = planAccountSource(proposal, before);
    const digest = accountSourcePlanDigest(plan);
    if (previous && previous.digest !== digest) {
        throw new Error("SYSTEM_ACCOUNT_SOURCE_INTENT_CONFLICT");
    }
    if (!previous?.completed) {
        const current = previous ? await records.read() : before;
        if (
            canonicalizeIJson(current) !== canonicalizeIJson(plan.before) &&
            canonicalizeIJson(current) !== canonicalizeIJson(plan.after)
        ) {
            throw new Error("SYSTEM_ACCOUNT_SOURCE_STATE_CHANGED");
        }
    }
    await assertMaintenance();
    return { journal, records, plan, digest, previous, assertMaintenance };
}

/** An incomplete write resumes from its exact outcome; completed replay never rewrites later user configuration. */
export async function applyAccountSourceTransition(
    prepared: Awaited<ReturnType<typeof prepareAccountSourceTransition>>,
    afterWrite?: () => Promise<void>,
) {
    const { journal, records, plan, assertMaintenance } = prepared;
    await assertMaintenance();
    const stored = await journal.prepare(plan);
    if (stored.completed) {
        return;
    }
    const current = await records.read();
    if (canonicalizeIJson(current) === canonicalizeIJson(plan.before)) {
        if (plan.before && plan.after) {
            await assertMaintenance();
            await records.replace(plan.before, plan.after);
        }
    } else if (canonicalizeIJson(current) !== canonicalizeIJson(plan.after)) {
        throw new Error("SYSTEM_ACCOUNT_SOURCE_STATE_CHANGED");
    }
    await afterWrite?.();
    await assertMaintenance();
    if (canonicalizeIJson(await records.read()) !== canonicalizeIJson(plan.after)) {
        throw new Error("SYSTEM_ACCOUNT_SOURCE_STATE_CHANGED");
    }
    await journal.complete(stored.digest);
}
