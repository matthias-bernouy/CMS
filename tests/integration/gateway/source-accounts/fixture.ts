import type { Db } from "mongodb";
import { MongoAccountEmailConfigurationStore } from "@bernouy/auth/mongo";
import { nativeStateFixture } from "../../../../packages/platform/sources/tests/native/fixture";
import { officialSourceIdentity } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/instances/system/execution/sources/identity";
import { planAccountSource } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/execution/accounts/plan";
import { prepareAccountSourceTransition } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/execution/accounts";

export async function accountSourceFixture(db: Db) {
    const f = await nativeStateFixture("ulvia/cms.email-templates");
    const scope = { instanceId: f.installation.instanceId, siteId: f.installation.siteId };
    const { format: _format, approval, status: _status, createdAt, updatedAt: _updated, ...fields } = f.installation;
    const proposal = {
        ...scope,
        expectedSnapshotDigest: `sha256:${"a".repeat(64)}`,
        installations: [
            {
                candidate: {
                    ...fields,
                    accountId: scope.instanceId,
                    source: approval.source,
                    ...officialSourceIdentity({
                        ...scope,
                        sourceId: approval.source.sourceId,
                        installationId: fields.id,
                    }),
                },
                status: "enabled" as const,
                createdAt,
            },
        ],
    };
    const identities = planAccountSource(proposal, null);
    const before = {
        revision: 3,
        emailVerification: { id: crypto.randomUUID(), version: 2, source: identities.previousIdentity },
        passwordReset: { id: crypto.randomUUID(), version: 4, source: identities.previousIdentity },
    };
    const records = new MongoAccountEmailConfigurationStore(db);
    await records.initialize(before);
    let stopped = true;
    const gate = async () => {
        if (!stopped) {
            throw new Error("WRITERS_ACTIVE");
        }
    };
    return {
        scope,
        proposal,
        before,
        records,
        gate,
        setStopped(value: boolean) {
            stopped = value;
        },
        prepare: () => prepareAccountSourceTransition(db, proposal, gate),
    };
}
