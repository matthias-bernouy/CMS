import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import {
    assertSourceScope,
    parseSourceInstallationReference,
    parseSourceSelectionStateHead,
    sourceSelectionReference,
    assertSourceRuntimeReady,
} from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type {
    SourceGatewayRoute,
    SourceGatewayRouteResolver,
    SourceGatewayRouteResolverOptions,
    SelectedSourceApi,
} from "./interfaces";
import { SourceMetadataCache } from "./metadata";
import { SourceRouteSelections } from "./selections";
import { SourceGatewayError } from "./errors";
import { sourceRouteInstallation } from "./installation";

/** Native exact Source routing; no catalogue/manifest projection and no report-derived authority. */
export class CatalogueSourceRouteResolver implements SourceGatewayRouteResolver {
    private readonly options: SourceGatewayRouteResolverOptions;
    private readonly graph: SourceRouteSelections;
    private readonly routes = new WeakSet<SourceGatewayRoute>();
    constructor(options: SourceGatewayRouteResolverOptions) {
        assertSourceScope(options.scope, options.scope);
        if (
            options.maxObservationAgeMs !== undefined &&
            (!Number.isSafeInteger(options.maxObservationAgeMs) || options.maxObservationAgeMs < 0)
        ) {
            throw new TypeError("Invalid Source observation age bound");
        }
        this.options = Object.freeze({
            ...options,
            scope: Object.freeze({ instanceId: options.scope.instanceId, siteId: options.scope.siteId }),
            selections: Object.freeze({
                get: options.selections.get.bind(options.selections),
                current: options.selections.current.bind(options.selections),
            }),
            installations: Object.freeze({
                get: options.installations.get.bind(options.installations),
                authorityState: options.installations.authorityState.bind(options.installations),
            }),
        });
        this.graph = new SourceRouteSelections(
            this.options.scope,
            this.options.selections,
            new SourceMetadataCache(options.sources),
        );
    }
    async describe(scope: SourceScope, sourceId: string): Promise<SelectedSourceApi | null> {
        assertSourceScope(scope, this.options.scope);
        const requested = parseSourceInstallationReference({
            ...this.options.scope,
            sourceId,
            installationId: "metadata",
        });
        const metadata = await this.options.selections.current(this.options.scope);
        if (!metadata) {
            return null;
        }
        const head = parseSourceSelectionStateHead(this.options.scope, metadata);
        const graph = await this.graph.get(head);
        const alias = graph.aliases.get(requested.sourceId);
        if (!alias) {
            return null;
        }
        const latest = await this.options.selections.current(this.options.scope);
        if (
            !latest ||
            canonicalizeIJson(parseSourceSelectionStateHead(this.options.scope, latest)) !== canonicalizeIJson(head)
        ) {
            throw new SourceGatewayError("stale_route", "Source selection changed during metadata lookup");
        }
        return Object.freeze({
            ...this.options.scope,
            requested: alias.requested,
            capabilities: alias.capabilities,
            events: alias.events,
            selectionState: head,
        });
    }
    async resolve(scope: SourceScope, sourceId: string): Promise<SourceGatewayRoute | null> {
        assertSourceScope(scope, this.options.scope);
        const requested = parseSourceInstallationReference({
            ...this.options.scope,
            sourceId,
            installationId: "route",
        });
        const metadata = await this.options.selections.current(this.options.scope);
        if (!metadata) {
            return null;
        }
        const head = parseSourceSelectionStateHead(this.options.scope, metadata);
        const graph = await this.graph.get(head);
        const alias = graph.aliases.get(requested.sourceId);
        if (!alias) {
            return null;
        }
        const reference = sourceSelectionReference(alias.selection);
        const found = await this.options.installations.get(reference);
        if (!found) {
            throw new SourceGatewayError("invalid_route", "Selected Source installation is missing");
        }
        const installation = sourceRouteInstallation(
            this.options.scope,
            alias.selection,
            alias.entry.source,
            found,
            this.now(),
            this.options.maxObservationAgeMs ?? 60_000,
        );
        const pin = graph.state.review.installations.find(
            (pin) => canonicalizeIJson(pin.reference) === canonicalizeIJson(reference),
        );
        if (pin?.authorityDigest !== installation.authorityDigest) {
            throw new SourceGatewayError("stale_route", "Selected Source approval changed since graph review");
        }
        const route = Object.freeze({
            ...this.options.scope,
            source: alias.entry.source,
            requested: alias.requested,
            capabilities: alias.capabilities,
            selection: alias.selection,
            installation,
            selectionState: head,
            grants: graph.state.grants,
        });
        this.routes.add(route);
        if (!(await this.isCurrent(route))) {
            throw new SourceGatewayError("stale_route", "Selected Source state changed during route lookup");
        }
        return route;
    }
    async isCurrent(route: SourceGatewayRoute): Promise<boolean> {
        if (!this.routes.has(route)) {
            return false;
        }
        return this.checkCurrent(route, true);
    }
    private async checkCurrent(route: SourceGatewayRoute, allowRenewal: boolean): Promise<boolean> {
        const reference = sourceSelectionReference(route.selection);
        try {
            const [head, rows] = await Promise.all([
                this.options.selections.current(this.options.scope),
                this.options.installations.authorityState([reference]),
            ]);
            if (!head) {
                return false;
            }
            const current = parseSourceSelectionStateHead(this.options.scope, head);
            if (
                current.revision !== route.selectionState.revision ||
                current.stateDigest !== route.selectionState.stateDigest ||
                !Array.isArray(rows) ||
                rows.length !== 1 ||
                !rows[0] ||
                Object.keys(rows[0]).sort().join(",") !== "authorityDigest,reference,revision" ||
                canonicalizeIJson(parseSourceInstallationReference(rows[0].reference)) !==
                    canonicalizeIJson(reference) ||
                rows[0].authorityDigest !== route.installation.authorityDigest
            ) {
                return false;
            }
            const now = this.now();
            const maxAgeMs = this.options.maxObservationAgeMs ?? 60_000;
            const elapsed = Date.parse(now) - Date.parse(route.installation.observation!.observedAt);
            const revision = route.installation.revision;
            if (rows[0].revision !== revision || elapsed > maxAgeMs) {
                // The old timestamp can expire while the metadata reads are in flight.
                // Only an actual, identical heartbeat can rescue the route. Fence it again.
                if (!allowRenewal || (rows[0].revision !== revision && rows[0].revision !== revision + 1)) {
                    return false;
                }
                const renewed = sourceRouteInstallation(
                    this.options.scope,
                    route.selection,
                    route.source,
                    await this.options.installations.get(reference),
                    this.now(),
                    maxAgeMs,
                );
                return (
                    renewed.revision === revision + 1 &&
                    renewed.authorityDigest === route.installation.authorityDigest &&
                    Date.parse(renewed.observation!.observedAt) >
                        Date.parse(route.installation.observation!.observedAt) &&
                    canonicalizeIJson(renewed.observation!.report) ===
                        canonicalizeIJson(route.installation.observation!.report) &&
                    this.checkCurrent({ ...route, installation: renewed }, false)
                );
            }
            assertSourceRuntimeReady(route.installation.installation, route.source, route.installation.observation!, {
                now,
                maxAgeMs,
            });
            return true;
        } catch {
            return false;
        }
    }
    private now() {
        return (this.options.now ?? (() => new Date().toISOString()))();
    }
}
