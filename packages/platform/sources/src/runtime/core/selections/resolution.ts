import type { SourceReference } from "ulvia-sources/interfaces/SourceRelease";
import type { AdmittedSourceRelease } from "ulvia-sources/interfaces/SourceAdmission";
import type { ResolvedSource } from "ulvia-sources/interfaces/ResolvedSource";
import type { SourceInstallation, SourceSelection } from "../../interfaces/SourceState";
import type { SourceSelectionCatalogue } from "../../interfaces/SourceSelectionPlan";
import { assertSourceAdmission } from "ulvia-sources/core/admission/registry";
import { resolveSource } from "ulvia-sources/core/execution/resolve";
import { validateSourceInstallation } from "../installation";
import { installationKey } from "./parse";

export interface SourceSelectionNode {
    readonly selection: SourceSelection;
    readonly installation: SourceInstallation;
    readonly view: ResolvedSource;
}
export interface SourceSelectionAlias {
    readonly node: SourceSelectionNode;
    readonly pin: SourceReference;
    readonly capabilities: ResolvedSource["capabilities"];
}

/** One read context owns and accounts for every admitted ancestor used by the graph. */
export async function resolveSourceSelections(
    selections: readonly SourceSelection[],
    installations: ReadonlyMap<string, SourceInstallation>,
    catalogue: SourceSelectionCatalogue,
) {
    const cached = new Map<string, AdmittedSourceRelease>();
    let bytes = 0;
    const reader = {
        get: async (id: string, version: string): Promise<AdmittedSourceRelease | null> => {
            const key = `${id}\0${version}`;
            if (cached.has(key)) {
                return cached.get(key)!;
            }
            const source = await catalogue.get(id, version);
            if (!source) {
                return null;
            }
            assertSourceAdmission(source);
            if (source.release.sourceId !== id || source.release.version !== version) {
                throw new TypeError("Source catalogue coordinate mismatch");
            }
            bytes += new TextEncoder().encode(source.canonicalJson).byteLength;
            if (cached.size >= 512 || bytes > 32 * 1024 * 1024) {
                throw new TypeError("Source selection metadata exceeds its count or 32 MiB byte bound");
            }
            cached.set(key, source);
            return source;
        },
    };
    const nodes: SourceSelectionNode[] = [];
    const aliases = new Map<string, SourceSelectionAlias>();
    let aliasCapabilities = 0;
    for (const selection of selections) {
        const installation = installations.get(installationKey(selection.sourceId, selection.installationId));
        const pin = installation?.approval.source;
        if (
            !installation ||
            installation.status !== "enabled" ||
            pin?.version !== selection.version ||
            pin.digest !== selection.digest
        ) {
            throw new TypeError("Selected Source does not have an enabled exact installation approval");
        }
        const source = await reader.get(selection.sourceId, selection.version);
        if (!source || source.digest !== selection.digest) {
            throw new TypeError("Selected exact Source is unavailable");
        }
        if ((await catalogue.isSelectable(selection.sourceId, selection.version)) !== true) {
            throw new TypeError("Selected Source is withdrawn from new selections");
        }
        validateSourceInstallation(installation, source);
        const node = { selection, installation, view: await resolveSource(reader, source) };
        nodes.push(node);
        for (const [index, ancestor] of node.view.lineage.entries()) {
            const id = ancestor.release.sourceId;
            if (aliases.has(id)) {
                throw new TypeError("Selected Sources have ambiguous API ancestry");
            }
            const owners = new Set(node.view.lineage.slice(index).map(({ digest }) => digest));
            const capabilities = node.view.capabilities.filter(({ owner }) => owners.has(owner.digest));
            aliasCapabilities += capabilities.length;
            if (aliasCapabilities > 8192) {
                throw new TypeError("Source authority capability inventory exceeds its bound");
            }
            aliases.set(id, {
                node,
                pin: { sourceId: id, version: ancestor.release.version, digest: ancestor.digest },
                capabilities,
            });
        }
    }
    return { nodes, aliases };
}
