import { createHash } from "node:crypto";
import { open, lstat } from "node:fs/promises";
import { join } from "node:path";
import type { MongoClient } from "mongodb";
import type { ProviderRuntimeEnv } from "../../../../runtimeEnv";
import type { LoadedSystemArtifacts } from "../../../../runtime/instances/system/artifacts";
import { createEnvelopeSecretCrypto } from "../../../../runtime/stores/envelopeCrypto";
import { MongoSourceCredentialStore } from "@bernouy/cms-gateway/source/credentials/mongo";
import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import { sourceStateOperatorLease } from "./lease";
import { readOperatorFile } from "./file";
import { officialSourceClusterPlan } from "../cluster/plan";
import { applyOfficialSourceCluster } from "../cluster/apply";
import { sourceStateApprovalTime } from "../execution/intent";

export async function runNativeSourceMaintenance(options: {
    mongo: MongoClient;
    env: Pick<ProviderRuntimeEnv, "CMS_KEK" | "ULVIA_MAINTENANCE_FILE" | "ULVIA_PROVIDER_PUBLIC_URL">;
    artifacts: LoadedSystemArtifacts;
    clock: () => string;
    checkpoint: string;
    apply?: { digest: string; directory: string };
}) {
    const { mongo, clock, checkpoint } = options;
    const env = { ...options.env, CMS_KEK: { ...options.env.CMS_KEK, keysHex: { ...options.env.CMS_KEK.keysHex } } };
    const artifacts = {
        ...options.artifacts,
        plan: deepFreeze(
            parseStrictJson(canonicalizeIJson(options.artifacts.plan), 512 * 1024, 16),
        ) as LoadedSystemArtifacts["plan"],
        sources: Object.freeze([...options.artifacts.sources]),
    };
    const apply = options.apply ? { ...options.apply } : undefined;
    const lease = await sourceStateOperatorLease(env.ULVIA_MAINTENANCE_FILE, checkpoint);
    if (Date.parse(sourceStateApprovalTime(clock())) < Date.parse(lease.checkpointCreatedAt)) {
        throw new Error("SYSTEM_SOURCE_STATE_CLOCK_PREDATES_CHECKPOINT");
    }
    // Planning verifies key availability and never rotates wrapping keys or provisions credentials.
    const crypto = await createEnvelopeSecretCrypto(mongo.db(), { ...env.CMS_KEK, rotateOnStart: false });
    const credentials = new MongoSourceCredentialStore(mongo.db(), crypto, clock);
    const context = {
        mongo,
        artifacts,
        credentials,
        clock,
        endpoint: env.ULVIA_PROVIDER_PUBLIC_URL,
        assertMaintenance: lease.assertMaintenance,
    };
    const cluster = await officialSourceClusterPlan(context);
    const digest = `sha256:${createHash("sha256")
        .update("ulvia-source-state-maintenance/v1\0")
        .update(
            canonicalizeIJson({ cluster, checkpointId: lease.checkpointId, checkpointDigest: lease.checkpointDigest }),
        )
        .digest("hex")}`;
    const plan = Object.freeze({
        format: "ulvia-source-state-maintenance/v1" as const,
        digest,
        checkpointId: lease.checkpointId,
        cluster,
    });
    if (!apply) {
        return plan;
    }
    if (apply.digest !== digest) {
        throw new Error("SYSTEM_SOURCE_STATE_CHECKPOINT_PLAN_CHANGED");
    }
    await lease.assertMaintenance();
    const directory = await lstat(apply.directory);
    if (!directory.isDirectory() || directory.isSymbolicLink() || (directory.mode & 0o077) !== 0) {
        throw new Error("SYSTEM_SOURCE_STATE_EXPORT_DIRECTORY_INVALID");
    }
    const path = join(apply.directory, "source-state-plan.json");
    const canonical = canonicalizeIJson(plan);
    try {
        const file = await open(path, "wx", 0o600);
        try {
            await file.writeFile(canonical);
            await file.sync();
        } finally {
            await file.close();
        }
        const parent = await open(apply.directory, "r");
        try {
            await parent.sync();
        } finally {
            await parent.close();
        }
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST" || (await readOperatorFile(path)).text !== canonical) {
            throw error;
        }
    }
    await credentials.init();
    await applyOfficialSourceCluster(context, cluster.digest);
    return plan;
}
