import type { AdmittedSourceRelease, SourceExecutionProjection } from "ulvia-sources/interfaces/SourceAdmission";
import type { ContractRelease } from "ulvia-sources/language/interfaces/ContractRelease";
import { admitPreparedRelease } from "ulvia-sources/language/core/admission/admitContractRelease";
import { compileContractBindings } from "ulvia-sources/language/core/bindings/compileContractBindings";
import { canonicalizeIJson } from "ulvia-sources/language/core/protocol/canonical";
import { deepFreeze } from "ulvia-sources/language/core/protocol/values";
import { parseProviderManifest } from "ulvia-sources/execution/manifests/core/parsing/parseProviderManifest";
import { sourceExecutionProjection } from "../projections";
import { sourceDelegationToExecution } from "./policy";

/** Explicit bridge for current Gateway callers; never publishes or approves an independent artifact. */
export async function projectSourceExecution(
    source: AdmittedSourceRelease,
    parent?: AdmittedSourceRelease,
): Promise<SourceExecutionProjection> {
    const {
        sourceId,
        kind: _kind,
        protocol: _protocol,
        hostname,
        publishedAt,
        connection,
        requires,
        delegation,
        extends: pin,
        ...fields
    } = source.release;
    const inherited = parent ? await sourceExecutionProjection(parent) : undefined;
    const release: ContractRelease = deepFreeze({
        ...fields,
        kind: "contract",
        protocol: "ulvia-provider/v1",
        contractId: sourceId,
        ...(pin ? { extends: { contractId: pin.sourceId, version: pin.version, digest: inherited!.api.digest } } : {}),
    });
    const api = await admitPreparedRelease(
        {
            release,
            canonicalJson: canonicalizeIJson(release),
            bindings: compileContractBindings(release),
        },
        source.fixtureAssets,
        source.documentationAssets,
    );
    return {
        api,
        ...(connection
            ? {
                  provider: parseProviderManifest({
                      ...connection,
                      kind: "provider-manifest",
                      protocol: "ulvia-provider/v1",
                      schemaDialect: "ulvia-schema/v1",
                      providerId: sourceId,
                      name: source.release.name,
                      version: source.release.version,
                      provenance: { publisherId: source.release.publisherId, publishedAt },
                      source: { sourceId, version: source.release.version, digest: source.digest, hostname },
                      requires: requires.map(({ sourceId: contractId, ...entry }) => ({ ...entry, contractId })),
                      implementations: [
                          {
                              contractId: sourceId,
                              version: source.release.version,
                              digest: api.digest,
                              requires: [],
                              ...(delegation ? { delegation: sourceDelegationToExecution(delegation) } : {}),
                          },
                      ],
                  }),
              }
            : {}),
    };
}
