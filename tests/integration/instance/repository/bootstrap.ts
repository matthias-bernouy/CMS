import { dirname, resolve } from "node:path";
import type { SourceRelease } from "@bernouy/ulvia-sources";
import { RepositoryNamespaceClient } from "@bernouy/repository/repository/namespaces";
import { RemoteRepositoryClient } from "@bernouy/repository/repository/publication";

export async function publishBundledReleases(url: string, providerUrl: string, token: string) {
    const root = resolve(import.meta.dir, "../../../../packages/runtimes/ulvia-cli/dist/bootstrap");
    const index = await Bun.file(resolve(root, "index.json")).json();
    const repositoryId = await new RepositoryNamespaceClient(url, { allowInsecureHttp: true }).identity();
    const namespace = new RepositoryNamespaceClient(url, {
        allowInsecureHttp: true,
        credential: {
            origin: new URL(url).origin,
            repositoryId,
            resolveToken: async () => token,
        },
    });
    await namespace.claim("ulvia");
    const client = new RemoteRepositoryClient(url, await namespace.ownedCredential("ulvia"), {
        allowInsecureHttp: true,
    });
    for (const path of index.sources as string[]) {
        const canonicalJson = (await Bun.file(resolve(root, path)).text()).trim();
        const release = JSON.parse(canonicalJson) as SourceRelease;
        await client
            .push({
                kind: "source",
                canonicalJson,
                assets: (release.documentation ?? []).map((document) => ({
                    id: `docs/${document.path}`,
                    bytes: Bun.file(resolve(root, dirname(path), "docs", document.path)),
                })),
            })
            .catch((error) => {
                throw new Error(`Publishing Source ${release.sourceId} failed: ${String(error)}`);
            });
    }
    const manifest = await Bun.file(resolve(root, index.executionHost)).json();
    if (!manifest.endpoint.allowedOrigins.includes(providerUrl)) {
        throw new Error("Documentation Provider must use an origin admitted by the bundled manifest");
    }
}
