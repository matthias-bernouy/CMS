import type { CollectionRelease } from "../../../../interfaces/CollectionRelease";
import type { UsageSnapshot } from "../snapshot";
import { documentUsageScanner } from "../scan";
import { localBlocDocuments } from "../localDocuments";
import { UsageLimitExceeded, type UsageCollector } from "./collector";

/** Iterative graph reachability: expand immutable markup once per root, inspect every root's values. */
export function usageGraph(snapshot: UsageSnapshot, releases: readonly CollectionRelease[], collector: UsageCollector) {
    const scanner = documentUsageScanner(releases);
    const blocs = new Map(
        snapshot.installed.collections.flatMap(({ release }) => release.blocs.map((bloc) => [bloc.id, bloc] as const)),
    );
    const owners = new Map(
        releases.flatMap((release) => release.blocs.map((bloc) => [bloc.id, release.collectionId] as const)),
    );
    const local = new Map(
        snapshot.records.filter(({ contributionId }) => !contributionId).map((record) => [record.tag, record]),
    );
    return (documents: Readonly<Record<string, string>>, context: string) => {
        const pending: string[] = [];
        const visited = new Set<string>();
        const enqueue = (id: string) => {
            collector.edge();
            const collectionId = owners.get(id);
            if (collectionId) {
                collector.add(
                    {
                        type: "resource",
                        kind: "bloc",
                        collectionId,
                        id,
                        scope: "runtime",
                        location: `${context}/bloc:${id}`,
                    },
                    context,
                );
            }
            if (!visited.has(id)) {
                collector.bloc();
                visited.add(id);
                pending.push(id);
            }
        };
        const read = (html: string, location: string) => {
            collector.document(html);
            try {
                const scanned = scanner.read(html, location);
                for (const reference of scanned.references) {
                    collector.add(reference, context);
                }
                for (const id of scanned.ids) {
                    enqueue(id);
                }
            } catch (error) {
                if (error instanceof UsageLimitExceeded) {
                    throw error;
                }
                collector.unknown(`${location}: ${error instanceof Error ? error.message : "unanalysable document"}`);
            }
        };
        for (const [name, html] of Object.entries(documents)) {
            read(html, name ? `${context}/${name}` : context);
        }
        for (let index = 0; index < pending.length; index++) {
            const id = pending[index]!;
            const location = `${context}/bloc:${id}`;
            const bloc = blocs.get(id);
            if (bloc) {
                for (const requirement of bloc.requires) {
                    collector.add(
                        { ...requirement, type: "capability", scope: "runtime", location: `${location}/requires` },
                        context,
                    );
                }
                read(bloc.markup, location);
                for (const used of bloc.uses) {
                    enqueue(used);
                }
            } else {
                const record = local.get(id);
                if (record) {
                    for (const [name, html] of Object.entries(localBlocDocuments(record))) {
                        read(html, `${location}/${name}`);
                    }
                } else if (!owners.has(id)) {
                    collector.unknown(`${location}: unknown Bloc ${id}`);
                }
            }
        }
    };
}
