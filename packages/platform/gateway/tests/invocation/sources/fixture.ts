import { createHash } from "node:crypto";
import { CatalogueSourceRouteResolver } from "@bernouy/cms-gateway/source";
import { admitSourceRelease } from "@bernouy/ulvia-sources";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import type {
    SourceSelection,
    StoredSourceSelections,
    StoredSourceInstallation,
    SourceSelectionStateHead,
    SourceCapabilityGrants,
} from "@bernouy/ulvia-sources/runtime";
import { planSourceSelections } from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import { nativeStateFixture } from "../../../../sources/tests/native/fixture";
import { sourceFixture } from "../../../../sources/tests/fixture";

export const hash = (value: unknown) => `sha256:${createHash("sha256").update(canonicalizeIJson(value)).digest("hex")}`;
export const grants = { default: "allow-selected" as const, denied: [] };

export async function routingFixture() {
    const native = await nativeStateFixture();
    const scope = { instanceId: native.installation.instanceId, siteId: native.installation.siteId };
    const sources = new Map<string, AdmittedSourceRelease>();
    const rows = new Map<string, StoredSourceInstallation>();
    const selections: SourceSelection[] = [];
    let state: StoredSourceSelections | null = null;
    let head: SourceSelectionStateHead | null = null;
    let now = "2026-12-12T00:00:01Z";
    const calls = { metadata: 0, selections: 0, installation: 0, authority: 0, source: 0 };
    const hooks: { afterInstallationRead?: () => Promise<void>; afterAuthorityRead?: () => void } = {};
    const catalogue = {
        get: async (id: string, version: string) => {
            calls.source++;
            return sources.get(`${id}\0${version}`) ?? null;
        },
        isSelectable: async () => true,
    };
    const resolver = new CatalogueSourceRouteResolver({
        scope,
        sources: catalogue,
        now: () => now,
        selections: {
            get: async () => {
                calls.selections++;
                return state;
            },
            current: async () => {
                calls.metadata++;
                return head;
            },
        },
        installations: {
            get: async (ref) => {
                calls.installation++;
                const row = rows.get(`${ref.sourceId}\0${ref.installationId}`) ?? null;
                await hooks.afterInstallationRead?.();
                return row;
            },
            authorityState: async (refs) => {
                calls.authority++;
                const snapshot = refs.map((reference) => {
                    const row = rows.get(`${reference.sourceId}\0${reference.installationId}`);
                    return {
                        reference,
                        authorityDigest: row?.authorityDigest ?? null,
                        revision: row?.revision ?? null,
                    };
                });
                hooks.afterAuthorityRead?.();
                return snapshot;
            },
        },
    });
    const replaceRow = (id: string, update: (value: StoredSourceInstallation) => StoredSourceInstallation) => {
        const key = `${id}\0${native.installation.id}`;
        const row = update(rows.get(key)!);
        rows.set(key, deepFreeze({ ...row, authorityDigest: hash(row.installation) }));
    };
    return {
        scope,
        calls,
        resolver,
        sources,
        rows,
        selections,
        hooks,
        catalogue,
        replaceRow,
        setClock(value: string) {
            now = value;
        },
        state: () => state!,
        head: () => head!,
        reset() {
            for (const key of Object.keys(calls) as (keyof typeof calls)[]) {
                calls[key] = 0;
            }
        },
        async add(id: string, override: Record<string, unknown> = {}, selected = true) {
            const source = await admitSourceRelease({ ...(await sourceFixture(id)), ...override }, catalogue);
            sources.set(`${id}\0${source.release.version}`, source);
            const pin = { sourceId: id, version: source.release.version, digest: source.digest };
            const installation = { ...native.installation, approval: { ...native.installation.approval, source: pin } };
            rows.set(
                `${id}\0${installation.id}`,
                deepFreeze({
                    installation,
                    revision: 1,
                    authorityDigest: hash(installation),
                    observation: { observedAt: "2026-12-12T00:00:00Z", report: { ...native.report, source: pin } },
                }),
            );
            if (selected) {
                selections.push({ ...scope, ...pin, installationId: installation.id });
            }
            return source;
        },
        async review(policy: SourceCapabilityGrants = grants) {
            const plan = await planSourceSelections(scope, selections, {
                sources: catalogue,
                grants: policy,
                installations: [...rows.values()].map(({ installation }) => installation),
            });
            state = deepFreeze({
                format: "ulvia-source-selections/v1",
                ...scope,
                revision: (state?.revision ?? 0) + 1,
                selections: structuredClone(selections).sort((a, b) =>
                    a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0,
                ),
                grants: policy,
                review: {
                    planDigest: hash(plan),
                    installations: selections
                        .toSorted((a, b) => (a.sourceId < b.sourceId ? -1 : 1))
                        .map((selection) => ({
                            reference: {
                                ...scope,
                                sourceId: selection.sourceId,
                                installationId: selection.installationId,
                            },
                            authorityDigest: rows.get(`${selection.sourceId}\0${selection.installationId}`)!
                                .authorityDigest,
                        })),
                },
                updatedAt: now,
            });
            head = deepFreeze({ ...scope, revision: state.revision, stateDigest: hash(state) });
        },
    };
}
