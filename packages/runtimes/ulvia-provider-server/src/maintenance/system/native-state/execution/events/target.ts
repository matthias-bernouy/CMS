import { createHash } from "node:crypto";
import type { SubscriptionTarget } from "@bernouy/cms-gateway/events";
import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import { assertSourceScope, parseSourceReference } from "@bernouy/ulvia-sources/runtime";
import type { OfficialSourceStateSnapshot } from "../../interfaces";
import type { EventSourceProposal, EventSourceMapping } from "./interfaces";
import { officialSourceIdentity } from "../../../../../runtime/instances/system/execution/sources/identity";

const targetFields = "accountId,capabilityId,contractId,digest,endpoint,installationId,instanceId,version";
/** The v1 recipient shape remains unchanged; only an explicitly reviewed official transport identity moves. */
export function parseEventTarget(value: unknown): SubscriptionTarget {
    const row = parseStrictJson(canonicalizeIJson(value, 4), 8192, 4) as SubscriptionTarget;
    if (
        !row ||
        Object.keys(row).sort().join(",") !== targetFields ||
        Object.values(row).some((field) => typeof field !== "string" || field.length < 1 || field.length > 2048) ||
        row.contractId !== "ulvia/cms.workflows" ||
        row.capabilityId !== "events.receive" ||
        !/^sha256:[a-f0-9]{64}$/u.test(row.digest)
    ) {
        throw new Error("SYSTEM_EVENT_SOURCE_TARGET_UNREVIEWED");
    }
    return deepFreeze(row);
}

/** No generic third-party recipient conversion. Bind the real reviewed predecessor snapshot and stable official audience. */
export function eventSourceMapping(
    proposal: EventSourceProposal,
    value: OfficialSourceStateSnapshot,
): EventSourceMapping | null {
    const canonical = canonicalizeIJson(value, 34);
    const snapshot = deepFreeze(parseStrictJson(canonical, 4 * 1024 * 1024, 34)) as OfficialSourceStateSnapshot;
    assertSourceScope(proposal, snapshot.scope);
    if (
        proposal.siteId !== "default" ||
        proposal.expectedSnapshotDigest !== `sha256:${createHash("sha256").update(canonical).digest("hex")}`
    ) {
        throw new Error("SYSTEM_EVENT_SOURCE_SNAPSHOT_CHANGED");
    }
    const old = snapshot.installation.installation;
    const pin = snapshot.plan.contracts.find(({ contractId }) => contractId === "ulvia/cms.workflows");
    const successor = proposal.installations.find(
        ({ candidate }) => candidate.source.sourceId === "ulvia/cms.workflows",
    )?.candidate;
    if (!pin && !successor) {
        return null;
    }
    if (
        !pin ||
        !successor ||
        old.providerId !== "ulvia/primary-provider" ||
        successor.authorityId !== old.providerId ||
        old.siteId !== proposal.siteId ||
        old.accountId !== proposal.instanceId ||
        successor.instanceId !== proposal.instanceId ||
        successor.siteId !== proposal.siteId ||
        successor.id !== old.id ||
        successor.accountId !== old.accountId ||
        successor.endpoint !== old.endpoint ||
        snapshot.installation.observation?.report.instanceId !== proposal.instanceId
    ) {
        throw new Error("SYSTEM_EVENT_SOURCE_TARGET_MISMATCH");
    }
    const source = parseSourceReference(successor.source);
    const identity = officialSourceIdentity({
        instanceId: proposal.instanceId,
        siteId: proposal.siteId,
        sourceId: source.sourceId,
        installationId: successor.id,
    });
    if (source.version !== pin.version || successor.runtimeInstanceId !== identity.runtimeInstanceId) {
        throw new Error("SYSTEM_EVENT_SOURCE_TARGET_MISMATCH");
    }
    const previous = parseEventTarget({
        installationId: old.id,
        contractId: pin.contractId,
        capabilityId: "events.receive",
        version: pin.version,
        digest: pin.digest,
        endpoint: old.endpoint,
        accountId: old.accountId,
        instanceId: proposal.instanceId,
    });
    const next = parseEventTarget({
        ...previous,
        version: source.version,
        digest: source.digest,
        instanceId: successor.runtimeInstanceId,
    });
    if (canonicalizeIJson(previous) === canonicalizeIJson(next)) {
        throw new Error("SYSTEM_EVENT_SOURCE_TARGET_MISMATCH");
    }
    return deepFreeze({ previous, next });
}
