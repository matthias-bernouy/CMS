import { expect } from "bun:test";
import { mkdtemp, mkdir, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MongoClient } from "mongodb";
import type { LoadedSystemArtifacts } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/instances/system/artifacts";
import { createEnvelopeSecretCrypto } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/stores/envelopeCrypto";
import { runNativeSourceMaintenance } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/operator/run";
import { MongoSourceCredentialStore } from "@bernouy/cms-gateway/source/credentials/mongo";
import { parseSourceMaintenancePlan } from "../../../../packages/runtimes/ulvia-cli/src/runtime/maintenance/migration/sources-protocol";

export async function nativeOperatorFixture(
    mongo: MongoClient,
    artifacts: LoadedSystemArtifacts,
    endpoint: string,
    clock: () => string,
) {
    const directory = await mkdtemp(join(tmpdir(), "ulvia-source-checkpoint-"));
    const checkpoint = join(directory, "checkpoint");
    const output = join(directory, "migration");
    const marker = join(directory, "maintenance.json");
    try {
        await mkdir(checkpoint, { mode: 0o700 });
        await mkdir(output, { mode: 0o700 });
        await writeFile(marker, JSON.stringify({ schema: "ulvia.maintenance-gate/v1" }), { mode: 0o600 });
        // Worker exercises receipt binding; real CLI checkpoint tree verification belongs to native release acceptance.
        await writeFile(
            join(checkpoint, "backup.json"),
            JSON.stringify({
                schema: "ulvia.installation-backup/v1",
                id: crypto.randomUUID(),
                createdAt: clock(),
                data: "/owned-test-data",
                treeDigest: "a".repeat(64),
                files: 1,
                bytes: 42,
                deploymentId: crypto.randomUUID(),
                version: "1.0.27",
            }),
            { mode: 0o600 },
        );
        const env = {
            CMS_KEK: {
                activeKeyId: "operator-test",
                keysHex: { "operator-test": Buffer.alloc(32, 7).toString("hex") },
                rotateOnStart: false,
            },
            ULVIA_MAINTENANCE_FILE: marker,
            ULVIA_PROVIDER_PUBLIC_URL: endpoint,
        };
        const cryptoPort = await createEnvelopeSecretCrypto(mongo.db(), env.CMS_KEK);
        const credentials = new MongoSourceCredentialStore(mongo.db(), cryptoPort, clock);
        await credentials.init();
        const options = { mongo, env, artifacts, clock, checkpoint };
        return {
            credentials,
            plan: async () => parseSourceMaintenancePlan(JSON.stringify(await runNativeSourceMaintenance(options))),
            apply: async (digest: string) => {
                const result = await runNativeSourceMaintenance({ ...options, apply: { digest, directory: output } });
                expect(JSON.parse(await readFile(join(output, "source-state-plan.json"), "utf8"))).toEqual(result);
                return parseSourceMaintenancePlan(JSON.stringify(result));
            },
            close: () => rm(directory, { recursive: true, force: true }),
        };
    } catch (error) {
        await rm(directory, { recursive: true, force: true });
        throw error;
    }
}
