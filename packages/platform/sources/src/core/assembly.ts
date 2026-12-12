import type { AdmittedContractRelease } from "@bernouy/ulvia-sources/language";
import type {
    ProviderManifest,
    ProviderContractImplementation,
    ProviderCapabilityRequirement,
} from "@bernouy/ulvia-sources/execution";
import type { AdmittedSourceRelease } from "ulvia-sources/interfaces/SourceAdmission";
import { sourceHostname } from "./hostname";
import { admitSourceRelease } from "./admission/index";
import { sourceDelegationFromExecution } from "./execution/policy";

/** Build/migration boundary: produce single source artifacts from verified execution descriptions. */
export async function assembleSourceReleases(
    manifest: ProviderManifest,
    apis: readonly AdmittedContractRelease[],
): Promise<readonly AdmittedSourceRelease[]> {
    if (apis.length > 512 || manifest.implementations.length > 512) {
        throw new TypeError("Source assembly budget exceeded");
    }
    const sources: AdmittedSourceRelease[] = [];
    const visiting = new Set<string>();
    const reader = {
        get: async (id: string, version: string) =>
            sources.find(({ release }) => release.sourceId === id && release.version === version) ?? null,
    };
    async function visit(
        pin: Pick<ProviderContractImplementation, "contractId" | "version" | "digest">,
    ): Promise<AdmittedSourceRelease> {
        const key = `${pin.contractId}@${pin.version}`;
        if (visiting.has(key) || visiting.size >= 24) {
            throw new TypeError("Cyclic or oversized source assembly lineage");
        }
        const existing = await reader.get(pin.contractId, pin.version);
        if (existing) {
            return existing;
        }
        const api = apis.find(
            ({ release, digest }) =>
                release.contractId === pin.contractId && release.version === pin.version && digest === pin.digest,
        );
        if (!api || api.release.publisherId !== manifest.provenance.publisherId) {
            throw new TypeError("Source assembly requires exact owned API descriptions");
        }
        visiting.add(key);
        const parent = api.release.extends ? await visit(api.release.extends) : null;
        const claim = manifest.implementations.find(
            (claim) =>
                claim.contractId === pin.contractId && claim.version === pin.version && claim.digest === pin.digest,
        );
        const { contractId: sourceId, kind: _kind, protocol: _protocol, extends: _extends, ...fields } = api.release;
        const { buildVersionRange, configuration, credentialSlots, endpoint, links, dataPolicy, recovery } = manifest;
        const source = await admitSourceRelease(
            {
                ...fields,
                sourceId,
                kind: "source",
                protocol: "ulvia-source/v1",
                hostname: await sourceHostname(sourceId),
                publishedAt: manifest.provenance.publishedAt,
                requires: mergeRequirements(claim ? [...manifest.requires, ...claim.requires] : []),
                ...(claim
                    ? {
                          connection: {
                              buildVersionRange,
                              configuration,
                              credentialSlots,
                              endpoint,
                              ...(links ? { links } : {}),
                              ...(dataPolicy ? { dataPolicy } : {}),
                              ...(recovery ? { recovery } : {}),
                          },
                      }
                    : {}),
                ...(claim?.delegation ? { delegation: sourceDelegationFromExecution(claim.delegation) } : {}),
                ...(parent
                    ? {
                          extends: {
                              sourceId: parent.release.sourceId,
                              version: parent.release.version,
                              digest: parent.digest,
                          },
                      }
                    : {}),
            },
            reader,
            [...(api.fixtureAssets ?? []), ...(api.documentationAssets ?? [])],
        );
        visiting.delete(key);
        sources.push(source);
        return source;
    }
    for (const claim of manifest.implementations) {
        await visit(claim);
    }
    for (const api of apis) {
        await visit({ contractId: api.release.contractId, version: api.release.version, digest: api.digest });
    }
    return Object.freeze(sources);
}

function mergeRequirements(requirements: readonly ProviderCapabilityRequirement[]) {
    const merged = new Map<string, ProviderCapabilityRequirement>();
    for (const requirement of requirements) {
        const key = `${requirement.contractId}\0${requirement.capabilityId}`;
        const previous = merged.get(key);
        if (previous && previous.versionRange !== requirement.versionRange) {
            throw new TypeError("Conflicting source requirement ranges require an explicit migration rule");
        }
        merged.set(key, { ...requirement, optional: requirement.optional && (previous?.optional ?? true) });
    }
    return [...merged.values()].map(({ contractId: sourceId, ...rest }) => ({ ...rest, sourceId }));
}
