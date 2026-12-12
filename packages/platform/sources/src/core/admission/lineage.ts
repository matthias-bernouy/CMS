import type { AdmittedSourceRelease, SourceReleaseReader } from "ulvia-sources/interfaces/SourceAdmission";
import type { SourceRelease } from "ulvia-sources/interfaces/SourceRelease";
import { canonicalizeIJson } from "ulvia-sources/language/core/protocol/canonical";
import { compileContractBindings } from "ulvia-sources/language/core/bindings/compileContractBindings";
import { validateDeprecationReferences } from "ulvia-sources/language/core/parsing/parseDeprecation";
import { validateSchemaResolvers } from "ulvia-sources/language/core/language/resolution/admission";
import { assertSourceAdmission } from "./registry";

/** Ancestor descriptions are verified directly; execution projections are not needed for admission. */
export async function verifySourceLineage(
    release: SourceRelease,
    sources: SourceReleaseReader,
): Promise<readonly AdmittedSourceRelease[]> {
    const parents: AdmittedSourceRelease[] = [];
    const visited = new Set([release.sourceId]);
    let current = release;
    let bytes = new TextEncoder().encode(canonicalizeIJson(release)).byteLength;
    while (current.extends) {
        const pin = current.extends;
        if (parents.length >= 23 || visited.has(pin.sourceId)) {
            throw new TypeError("Source lineage exceeds its depth bound or contains a cycle");
        }
        const parent = await sources.get(pin.sourceId, pin.version);
        if (
            !parent ||
            parent.release.sourceId !== pin.sourceId ||
            parent.release.version !== pin.version ||
            parent.digest !== pin.digest
        ) {
            throw new TypeError("Exact parent source is unavailable");
        }
        assertSourceAdmission(parent);
        bytes += new TextEncoder().encode(parent.canonicalJson).byteLength;
        if (bytes > 32 * 1024 * 1024) {
            throw new TypeError("Source lineage exceeds its byte bound");
        }
        visited.add(pin.sourceId);
        parents.push(parent);
        current = parent.release;
    }
    const lineage = [release, ...parents.map((parent) => parent.release)].toReversed();
    const capabilities = lineage.flatMap((entry) => entry.capabilities);
    const events = lineage.flatMap((entry) => entry.events ?? []);
    for (const [kind, declarations] of [
        ["capability", capabilities],
        ["event", events],
    ] as const) {
        const ids = declarations.map(({ id }) => id);
        if (new Set(ids).size !== ids.length) {
            throw new TypeError(`Source specialization cannot redeclare an inherited ${kind}`);
        }
    }
    validateDeprecationReferences(capabilities);
    validateDeprecationReferences(events, false, "events");
    validateSchemaResolvers({ capabilities, events });
    compileContractBindings({ ...release, capabilities });
    for (const selector of release.delegation?.sources ?? []) {
        if (selector !== "*" && !capabilities.some(({ id }) => id === selector)) {
            throw new TypeError(`Unknown Source delegation origin: ${selector}`);
        }
    }
    return Object.freeze(parents);
}
