import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { compileOfficialSources } from "@bernouy/ulvia-provider/build";
import { runtimeBuildInputDigest } from "./runtime-identity";

/** Exact executable claims come only from the SDK-backed manifest shipped with this build. */
export async function writeExecutionSupport(
    bootstrapRoot: string,
    repositoryRoot = resolve(import.meta.dir, ".."),
): Promise<void> {
    const root = resolve(repositoryRoot, "packages/runtimes/ulvia-provider-server");
    const source = resolve(root, "dist/generated");
    const edge = resolve(root, "../cms-edge-server/dist/generated");
    const provider = resolve(repositoryRoot, "packages/surfaces/ulvia-provider/dist/generated");
    await Promise.all([source, edge, provider].map((directory) => mkdir(directory, { recursive: true })));
    const manifest = JSON.parse(await readFile(resolve(bootstrapRoot, "execution-host.json"), "utf8")) as {
        providerId: string;
        implementations: { contractId: string; version: string; digest: string }[];
    };
    const { version: buildVersion } = JSON.parse(await readFile(resolve(root, "package.json"), "utf8")) as {
        version: string;
    };
    const releases = manifest.implementations.map(({ contractId, version, digest }) => ({
        contractId,
        version,
        digest,
    }));
    const sources = await compileOfficialSources();
    const buildDigest = await runtimeBuildInputDigest(
        repositoryRoot,
        await readFile(resolve(bootstrapRoot, "feature-runtime.json")),
    );
    await writeFile(
        resolve(edge, "supported.json"),
        `${JSON.stringify(
            releases.filter(({ contractId }) => contractId === "ulvia/cms.installations"),
            null,
            4,
        )}\n`,
    );
    const installations = sources.find(({ release }) => release.sourceId === "ulvia/cms.installations");
    if (!installations) {
        throw new Error("Missing Installations Source");
    }
    await writeFile(
        resolve(edge, "installations-source.json"),
        JSON.stringify({
            sourceId: installations.release.sourceId,
            version: installations.release.version,
            digest: installations.digest,
        }),
    );
    const routing = releases.find(({ contractId }) => contractId === "ulvia/provider.routing");
    if (!routing) {
        throw new Error("The official inventory has no host routing contract");
    }
    await writeFile(
        resolve(edge, "routing-contract.json"),
        `${JSON.stringify({ ...routing, canonicalJson: (await sourceExecutionProjection(sources.find(({ release }) => release.sourceId === routing.contractId)!)).api.canonicalJson }, null, 4)}\n`,
    );
    await writeFile(
        resolve(source, "supported-releases.json"),
        `${JSON.stringify({ providerId: manifest.providerId, buildVersion, buildDigest, releases, sources: sources.map(({ release, digest }) => ({ sourceId: release.sourceId, version: release.version, digest })) }, null, 4)}\n`,
    );
    await cp(resolve(bootstrapRoot, "feature-runtime.json"), resolve(provider, "runtime.json"));
}
