import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { MongoClient } from "mongodb";
import { MongoQuotaStore } from "@bernouy/resource-quotas/mongo";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { instanceDatabaseName } from "../../../packages/runtimes/ulvia-provider-server/src/runtime/stores/storageRoots";
process.umask(0o077);
const repository = resolve(import.meta.dir, "../../.."),
    root = join(repository, "artifacts/agent-system"),
    visual = join(root, "visual"),
    configuration = await Bun.file(join(visual, "configuration.json")).json(),
    allocation = await Bun.file(join(visual, "allocation.json")).json();
if (
    configuration.origin !== "http://agent-visual.localhost:18800" ||
    allocation.instanceId !== configuration.instanceId
) {
    throw new Error("Only the isolated visual fixture is authorized");
}
const manifest = await Bun.file(
    join(repository, "packages/runtimes/ulvia-cli/dist/bootstrap/providers/primary-provider/definition.json"),
).json();
if (manifest.version !== "2.6.0") {
    throw new Error("Generate the exact candidate bootstrap first");
}
const mongo = new MongoClient(allocation.mongoUrl);
await mongo.connect();
try {
    const instance = await mongo.db().collection("ulvia_provider_instances").findOne({ id: configuration.instanceId });
    if (instance?.status !== "ready" || instance.cmsUrl !== configuration.origin) {
        throw new Error("Expected ready visual instance");
    }
    const db = mongo.db(instanceDatabaseName(instance.storageKey)),
        ledger = await new MongoQuotaStore(db).get(instance.id);
    if (
        !ledger ||
        ledger.reservations.some((r) =>
            ["sandbox.active", "browser.active", "llm.active"].some((n) => r.amounts[n as keyof typeof r.amounts] > 0),
        )
    ) {
        throw new Error("Wait for active jobs and machines to settle before the fixture transition");
    }
    if (await db.collection("sandbox_workspace_pools").countDocuments({})) {
        throw new Error("An allocation already exists; inspect it rather than recreating it");
    }
    const limits = {
        ...ledger.allocation.limits,
        "sandbox.diskBytes": 6 * 1024 ** 3,
        "sandbox.snapshotBytes": 16 * 1024 ** 3,
        "sandbox.memoryBytes": 7 * 1024 ** 3,
    };
    await Bun.write(
        join(visual, "workspace-resource-update.json"),
        JSON.stringify(
            {
                format: "execution-allocation-update/v1",
                mongoUrl: allocation.mongoUrl,
                instanceId: instance.id,
                origin: instance.cmsUrl,
                expectedAllocationRevision: ledger.allocation.revision,
                expectedPolicyRevision: ledger.policy.revision,
                allocation: { ...ledger.allocation, revision: ledger.allocation.revision + 1, limits },
                policy: { ...ledger.policy, revision: ledger.policy.revision + 1, limits },
            },
            null,
            2,
        ),
    );
    await Bun.write(
        join(visual, "workspace-allocation.json"),
        JSON.stringify(
            {
                format: "workspace-allocation/v1",
                mongoUrl: allocation.mongoUrl,
                instanceId: instance.id,
                origin: instance.cmsUrl,
                expectedRevision: null,
                enabled: true,
                maximumWorkspaces: 2,
                maximumActive: 1,
            },
            null,
            2,
        ),
    );
    const before = {
        pages: await db.collection("pages").find({}).sort({ _id: 1 }).limit(257).toArray(),
        collections: await db.collection("collection_installations").find({}).sort({ _id: 1 }).limit(257).toArray(),
        others: await mongo
            .db()
            .collection("ulvia_provider_instances")
            .find({ id: { $ne: instance.id } }, { projection: { id: 1, revision: 1, status: 1 } })
            .sort({ id: 1 })
            .limit(51)
            .toArray(),
        conversations: await db.collection("agent_conversations").countDocuments({}),
    };
    if (before.pages.length > 256 || before.collections.length > 256 || before.others.length > 50) {
        throw new Error("Fixture inventory exceeds review bound");
    }
    const old = await Bun.file(join(visual, "agents-identity-review.json")).json();
    const plan = {
        format: "visual-workspaces-transition/v1",
        instanceId: instance.id,
        origin: instance.cmsUrl,
        input: {
            expectedRevision: instance.revision,
            administratorSub: old.input.administratorSub,
            manifestDigest: `sha256:${createHash("sha256").update(canonicalizeIJson(manifest)).digest("hex")}`,
        },
        nodesFile: join(root, "ws/local-workspace/nodes.json"),
        before,
    };
    await Bun.write(join(visual, "workspace-transition.json"), JSON.stringify(plan, null, 2));
    console.log(
        JSON.stringify({
            prepared: true,
            instanceId: instance.id,
            revision: instance.revision,
            targetManifest: manifest.version,
            stored: 2,
            active: 1,
            pages: before.pages.length,
            conversations: before.conversations,
        }),
    );
} finally {
    await mongo.close();
}
