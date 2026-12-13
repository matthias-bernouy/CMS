import type { nativeMigrationFixtures } from "./fixture";
import { MongoSourceCatalogue } from "@bernouy/repository/sources/mongo";
import { MongoSourceInstallationStore } from "@bernouy/repository/sources/runtime/mongo";

/** Technical report fixture only. Authenticated SDK/HTTP report activation has its own integration journey. */
export async function observeBetweenAttempts(
    fixture: Awaited<ReturnType<typeof nativeMigrationFixtures>>["fixtures"][number],
) {
    const { proposal, site, clock } = fixture;
    const scope = { instanceId: proposal.instanceId, siteId: proposal.siteId };
    const sources = new MongoSourceCatalogue(site.db);
    const store = new MongoSourceInstallationStore(
        site.db,
        scope,
        {
            get: sources.get.bind(sources),
            isSelectable: async () => true,
        },
        clock,
    );
    const candidate = proposal.installations[0]!.candidate;
    const reference = { ...scope, sourceId: candidate.source.sourceId, installationId: candidate.id };
    return store.recordObservation(reference, 1, {
        protocol: "ulvia-source-runtime/v1",
        source: candidate.source,
        instanceId: candidate.runtimeInstanceId,
        account: { id: candidate.accountId, label: "Owned report fixture" },
        build: { version: "1.0.0", digest: `sha256:${"a".repeat(64)}` },
        status: "ready",
    });
}
