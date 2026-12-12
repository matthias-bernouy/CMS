import { admitSourceRelease } from "@bernouy/ulvia-sources";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import type { SourceSelection, SourceInstallation, SourceSelectionContext } from "@bernouy/ulvia-sources/runtime";
import { nativeStateFixture } from "../fixture";
import { sourceFixture } from "../../fixture";

export const scope = { instanceId: "cms:instance", siteId: "default" };
export const grants = { default: "allow-selected" as const, denied: [] };

export async function selectionFixture() {
    const records = new Map<string, AdmittedSourceRelease>();
    const sources: AdmittedSourceRelease[] = [];
    const selections: SourceSelection[] = [];
    const installations: SourceInstallation[] = [];
    const reads: string[] = [];
    const available = new Set<string>();
    const template = (await nativeStateFixture()).installation;
    const reader = { get: async (id: string, version: string) => records.get(`${id}\0${version}`) ?? null };
    return {
        sources,
        selections,
        installations,
        reads,
        available,
        context: {
            installations,
            grants,
            sources: {
                get: async (id, version) => {
                    reads.push(`${id}\0${version}`);
                    return reader.get(id, version);
                },
                isSelectable: async (id, version) => available.has(`${id}\0${version}`),
            },
        } satisfies SourceSelectionContext,
        async add(id: string, override: Record<string, unknown> = {}, selected = true) {
            const source = await admitSourceRelease({ ...(await sourceFixture(id)), ...override }, reader);
            const pin = { sourceId: id, version: source.release.version, digest: source.digest };
            sources.push(source);
            records.set(`${id}\0${pin.version}`, source);
            available.add(`${id}\0${pin.version}`);
            if (selected) {
                selections.push({ ...scope, ...pin, installationId: template.id });
                installations.push({ ...template, approval: { ...template.approval, source: pin } });
            }
            return source;
        },
    };
}
