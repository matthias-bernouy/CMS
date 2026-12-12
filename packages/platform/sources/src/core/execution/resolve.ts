import type { AdmittedSourceRelease, SourceReleaseReader } from "ulvia-sources/interfaces/SourceAdmission";
import type { ResolvedSource } from "ulvia-sources/interfaces/ResolvedSource";
import { assertSourceAdmission } from "../admission/registry";

/** Resolve only exact verified ancestors, preserving declaring ownership and bounded work. */
export async function resolveSource(
    sources: SourceReleaseReader,
    concrete: AdmittedSourceRelease,
): Promise<ResolvedSource> {
    const lineage: AdmittedSourceRelease[] = [];
    const visited = new Set<string>();
    let bytes = 0;
    let current = concrete;
    while (true) {
        assertSourceAdmission(current);
        bytes += new TextEncoder().encode(current.canonicalJson).byteLength;
        if (lineage.length >= 24 || visited.has(current.release.sourceId) || bytes > 32 * 1024 * 1024) {
            throw new TypeError("Source lineage exceeds its byte/depth bound or contains a cycle");
        }
        visited.add(current.release.sourceId);
        lineage.push(current);
        const pin = current.release.extends;
        if (!pin) {
            break;
        }
        const parent = await sources.get(pin.sourceId, pin.version);
        if (
            !parent ||
            parent.release.sourceId !== pin.sourceId ||
            parent.release.version !== pin.version ||
            parent.digest !== pin.digest
        ) {
            throw new TypeError("Source ancestor does not match its exact coordinate and digest");
        }
        current = parent;
    }
    const declarations = lineage.toReversed().map(({ release, digest }) => ({
        release,
        owner: Object.freeze({ sourceId: release.sourceId, version: release.version, digest }),
    }));
    return Object.freeze({
        release: concrete.release,
        digest: concrete.digest,
        lineage: Object.freeze(lineage.map(({ release, digest }) => Object.freeze({ release, digest }))),
        capabilities: Object.freeze(
            declarations.flatMap(({ release, owner }) =>
                release.capabilities.map((definition) => Object.freeze({ owner, definition })),
            ),
        ),
        events: Object.freeze(
            declarations.flatMap(({ release, owner }) =>
                (release.events ?? []).map((definition) => Object.freeze({ owner, definition })),
            ),
        ),
    });
}
