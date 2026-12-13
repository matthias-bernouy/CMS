import { createHash } from "node:crypto";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { resolveContract } from "@bernouy/ulvia-sources/language";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import { assertSourceRuntimeReady } from "@bernouy/ulvia-sources/runtime";
import type { SourceGatewayRoute } from "@bernouy/cms-gateway/source";
import type { ReleaseCatalogue } from "@bernouy/repository/contracts/catalogue";
import type { InitializationExecution } from "@bernouy/repository/collections/installations";
import type { createNativeSourceGateway } from "../../gateway/native/sources";

export type InitializationGateway = Pick<
    Awaited<ReturnType<typeof createNativeSourceGateway>>,
    "scope" | "routes" | "selections" | "installations"
>;

/** A v1 collection consumes an exact API witness. Only native approvals authorize its use. */
export function initializationExecution(gateway: InitializationGateway, releases: ReleaseCatalogue) {
    const { scope, routes, selections, installations } = gateway;
    return async (): Promise<InitializationExecution> => {
        const head = await selections.current(scope);
        const state = await selections.get(scope);
        if (
            !state ||
            !head ||
            head.revision !== state.revision ||
            !state.selections.length ||
            state.selections.length > 64
        ) {
            throw conflict();
        }
        const selected = [];
        const resolved: SourceGatewayRoute[] = [];
        const hash = createHash("sha256").update("ulvia-initialization-sources/v1\0").update(canonicalizeIJson(head));
        let bytes = 0;
        for (const pin of state.selections) {
            const route = await routes.resolve(scope, pin.sourceId);
            if (
                !route ||
                route.selectionState.stateDigest !== head.stateDigest ||
                canonicalizeIJson(route.selection) !== canonicalizeIJson(pin) ||
                !route.installation.observation
            ) {
                throw conflict();
            }
            bytes +=
                Buffer.byteLength(route.source.canonicalJson) +
                Buffer.byteLength(canonicalizeIJson(route.installation));
            if (bytes > 32 * 1024 * 1024) {
                throw conflict();
            }
            const { api } = await sourceExecutionProjection(route.source);
            selected.push(await resolveContract(releases, api));
            resolved.push(route);
            hash.update("\0").update(
                canonicalizeIJson({
                    authority: route.installation.authorityDigest,
                    report: route.installation.observation.report,
                }),
            );
        }
        const current = await installations.authorityState(state.review.installations.map((item) => item.reference));
        const latest = await selections.current(scope);
        if (
            !latest ||
            canonicalizeIJson(latest) !== canonicalizeIJson(head) ||
            current.length !== resolved.length ||
            current.some(
                (row, index) =>
                    row.authorityDigest !== resolved[index]!.installation.authorityDigest ||
                    row.revision !== resolved[index]!.installation.revision ||
                    canonicalizeIJson(row.reference) !==
                        canonicalizeIJson(state.review.installations[index]!.reference),
            )
        ) {
            throw conflict();
        }
        const now = new Date().toISOString();
        for (const { installation, source } of resolved) {
            assertSourceRuntimeReady(installation.installation, source, installation.observation!, {
                now,
                maxAgeMs: 60_000,
            });
        }
        return {
            selected,
            denied: state.grants.denied.map(({ sourceId: contractId, capabilityId }) => ({ contractId, capabilityId })),
            fingerprint: "sha256:" + hash.digest("hex"),
        };
    };
}
function conflict() {
    return Object.assign(new Error("Initialization execution changed or is unavailable"), { status: 409 });
}
