import { admitSourceRelease, sourceHostname } from "@bernouy/ulvia-sources";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import type { SourceDefinition } from "../interfaces";
import { snapshotSourceDescriptions } from "./snapshot";
import { compileDocuments } from "ulvia-sdk/compiler/contracts/documents";
import { compileFixtures } from "ulvia-sdk/compiler/contracts/fixtures";

/** Emit canonical Sources directly; no Contract or Provider admission occurs. */
export async function compileSourceDescriptions(
    definitions: readonly SourceDefinition[],
): Promise<AdmittedSourceRelease[]> {
    const snapshots = snapshotSourceDescriptions(definitions);
    const admitted = new Map<string, AdmittedSourceRelease>();
    const reader = { get: async (id: string, version: string) => admitted.get(`${id}\0${version}`) ?? null };
    for (const snapshot of snapshots) {
        const { metadata } = snapshot;
        const documents = await compileDocuments(snapshot.documents);
        const fixtures = await compileFixtures(snapshot.fixtures);
        const parent = snapshot.parent ? await reader.get(snapshot.parent.sourceId, snapshot.parent.version) : null;
        const source = await admitSourceRelease(
            {
                ...metadata,
                kind: "source",
                protocol: "ulvia-source/v1",
                hostname: metadata.hostname ?? (await sourceHostname(metadata.sourceId)),
                ...(parent
                    ? {
                          extends: {
                              sourceId: parent.release.sourceId,
                              version: parent.release.version,
                              digest: parent.digest,
                          },
                      }
                    : {}),
                ...(documents.metadata.length ? { documentation: documents.metadata } : {}),
                ...(fixtures.metadata.length ? { fixtureAssets: fixtures.metadata } : {}),
            },
            reader,
            [...documents.assets, ...fixtures.assets],
        );
        const key = `${source.release.sourceId}\0${source.release.version}`;
        const previous = admitted.get(key);
        if (previous && previous.digest !== source.digest) {
            throw new TypeError("Conflicting immutable Source definitions");
        }
        admitted.set(key, previous ?? source);
    }
    return [...admitted.values()];
}
