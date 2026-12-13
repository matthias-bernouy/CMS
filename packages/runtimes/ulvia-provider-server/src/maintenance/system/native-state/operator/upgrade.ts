import { isAbsolute, resolve } from "node:path";
import { MongoClient } from "mongodb";
import { readProviderRuntimeEnv } from "../../../../runtimeEnv";
import { bundledBootstrapSources } from "../../../../runtime/instances/system/bootstrap";
import { loadSystemArtifacts } from "../../../../runtime/instances/system/artifacts";
import { runNativeSourceMaintenance } from "./run";

async function main() {
    const [mode, checkpoint, digest, directory, ...extra] = process.argv.slice(2);
    if (
        extra.length ||
        !["plan", "apply"].includes(mode ?? "") ||
        !checkpoint ||
        !isAbsolute(checkpoint) ||
        resolve(checkpoint) !== checkpoint ||
        (mode === "plan" && (digest || directory)) ||
        (mode === "apply" &&
            (!/^sha256:[a-f0-9]{64}$/u.test(digest ?? "") ||
                !directory ||
                !isAbsolute(directory) ||
                resolve(directory) !== directory))
    ) {
        throw new Error("SYSTEM_SOURCE_STATE_OPERATOR_ARGUMENTS_INVALID");
    }
    const env = readProviderRuntimeEnv(process.env);
    const mongo = new MongoClient(env.MONGO_URL, { serverSelectionTimeoutMS: 5000 });
    try {
        await mongo.connect();
        const artifacts = await loadSystemArtifacts(bundledBootstrapSources(env.ULVIA_BOOTSTRAP_DIR).providers);
        const plan = await runNativeSourceMaintenance({
            mongo,
            env,
            artifacts,
            clock: () => new Date().toISOString(),
            checkpoint,
            ...(mode === "apply" ? { apply: { digest: digest!, directory: directory! } } : {}),
        });
        await Bun.write(Bun.stdout, `${JSON.stringify(plan)}\n`);
    } finally {
        await mongo.close();
    }
}
try {
    await main();
} catch (error) {
    const code =
        error instanceof Error && /^SYSTEM_[A-Z_]+$/u.test(error.message)
            ? error.message
            : "SYSTEM_SOURCE_STATE_MAINTENANCE_FAILED";
    await Bun.write(Bun.stderr, `${JSON.stringify({ error: code })}\n`);
    process.exitCode = 1;
}
