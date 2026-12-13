import {
    assertSourceScope,
    parseSourceInstallationReference,
    parseSourceSelections,
    parseSourceCapabilityGrants,
} from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import type { SourceAdministration, SourceAdministrationOptions } from "../../interfaces/administration";
import { sourceInstallationSummary, sourceSelectionSummary } from "./projection";
import { SourceAdministrationError, sourceAdministrationResult, protectSourceSelections } from "./guard";

/** CMS-owned administration only. Stores remain responsible for exact approvals, graph review and atomic revision CAS. */
export function createSourceAdministration<Context>(
    options: SourceAdministrationOptions<Context>,
): SourceAdministration<Context> {
    const scope = Object.freeze({ instanceId: options.scope.instanceId, siteId: options.scope.siteId });
    assertSourceScope(scope, scope);
    const protectedSources = deepFreeze(structuredClone(options.protectedSources));
    const administrator = options.administrator.bind(options);
    const get = options.installations.get.bind(options.installations);
    const page = options.installations.page.bind(options.installations);
    const setStatus = options.installations.setStatus.bind(options.installations);
    const selections = options.selections.get.bind(options.selections);
    const replace = options.selections.replace.bind(options.selections);
    const capture = <T>(value: T): T =>
        deepFreeze(parseStrictJson(canonicalizeIJson(value, 16), 2 * 1024 * 1024, 16)) as T;
    const current = async () => {
        const state = await selections(scope);
        if (!state) {
            throw new SourceAdministrationError("INVALID_STATE");
        }
        return state;
    };
    return Object.freeze<SourceAdministration<Context>>({
        list: (context, value) =>
            sourceAdministrationResult(async () => {
                const input = capture(value);
                await administrator(context, input);
                const result = await page(input);
                await administrator(context, input);
                return {
                    items: result.items.map(sourceInstallationSummary),
                    ...(result.nextCursor ? { nextCursor: result.nextCursor } : {}),
                };
            }),
        get: (context, value) =>
            sourceAdministrationResult(async () => {
                const input = capture(value);
                const reference = parseSourceInstallationReference({ ...scope, ...input });
                assertSourceScope(reference, scope);
                await administrator(context, input);
                const found = await get(reference);
                await administrator(context, input);
                return found ? { found: true, installation: sourceInstallationSummary(found) } : { found: false };
            }),
        status: (context, value) =>
            sourceAdministrationResult(async () => {
                const input = capture(value);
                const reference = parseSourceInstallationReference({
                    ...scope,
                    sourceId: input.sourceId,
                    installationId: input.installationId,
                });
                if (
                    !Number.isSafeInteger(input.expectedRevision) ||
                    input.expectedRevision < 1 ||
                    !["enabled", "disabled", "revoked"].includes(input.status)
                ) {
                    throw new SourceAdministrationError("INVALID_INPUT");
                }
                await administrator(context, input);
                if (protectedSources.some(({ sourceId }) => sourceId === input.sourceId)) {
                    throw new SourceAdministrationError("FORBIDDEN");
                }
                await administrator(context, input);
                return sourceInstallationSummary(
                    await setStatus(reference, input.expectedRevision, input.status, () =>
                        administrator(context, input),
                    ),
                );
            }),
        selections: (context) =>
            sourceAdministrationResult(async () => {
                const input = {};
                await administrator(context, input);
                const state = await current();
                await administrator(context, input);
                return sourceSelectionSummary(state);
            }),
        replace: (context, value) =>
            sourceAdministrationResult(async () => {
                const input = capture(value);
                const selected = parseSourceSelections(
                    scope,
                    input.selections.map((pin) => ({ ...scope, ...pin })),
                );
                const grants = parseSourceCapabilityGrants(input.grants);
                await administrator(context, input);
                const previous = await current();
                protectSourceSelections(
                    protectedSources,
                    previous,
                    selected.map(({ sourceId, version, digest, installationId }) => ({
                        sourceId,
                        version,
                        digest,
                        installationId,
                    })),
                    grants,
                );
                await administrator(context, input);
                const result = await replace(scope, selected, input.expectedRevision, grants, () =>
                    administrator(context, input),
                );
                return sourceSelectionSummary(result.state);
            }),
    });
}
