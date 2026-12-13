import { assertSourceScope, sourceCapabilityGranted } from "@bernouy/ulvia-sources/runtime";
import { parseVersionRange, satisfiesVersionRange } from "@bernouy/ulvia-sources/language/compatibility";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { SourceGatewayInvocation, SourceTargetPin } from "./interfaces/invocation";
import type { SourceGatewayOptions, SourceAuthorizedInvocation } from "./interfaces/ports";
import type { SourceGatewayRoute } from "../interfaces";
import { SourceGatewayError } from "../errors";

export function sourceTarget(route: SourceGatewayRoute, requested = route.requested): SourceTargetPin {
    const installation = route.installation.installation;
    return Object.freeze({
        authorityId: installation.authorityId,
        source: installation.approval.source,
        requested,
        installationId: installation.id,
        authorityDigest: route.installation.authorityDigest,
        runtimeInstanceId: installation.runtimeInstanceId,
        accountId: installation.accountId,
        endpoint: installation.endpoint,
    });
}

export class SourceGatewayAuthorization {
    constructor(private readonly options: SourceGatewayOptions) {}
    async prepare(
        invocation: SourceGatewayInvocation,
        intent: "invocation" | "receiver" = "invocation",
    ): Promise<SourceAuthorizedInvocation> {
        assertSourceScope(invocation, this.options.scope);
        if (invocation.delegationTicket !== undefined) {
            throw new SourceGatewayError("not_authorized", "Native delegation authority is not mounted");
        }
        const route = await this.options.routes.resolve(this.options.scope, invocation.sourceId);
        if (!route) {
            throw new SourceGatewayError("not_selected", "No Source is selected for this API");
        }
        if (
            route.instanceId !== invocation.instanceId ||
            route.siteId !== invocation.siteId ||
            route.requested.sourceId !== invocation.sourceId
        ) {
            throw new SourceGatewayError("invalid_route", "Source route escaped its requested scope");
        }
        const resolved = route.capabilities.find(({ definition }) => definition.id === invocation.capabilityId);
        if (!resolved) {
            throw new SourceGatewayError("invalid_route", "Selected Source does not expose this capability");
        }
        const capability = resolved.definition;
        if (
            (invocation.bindingTransport && !invocation.bindingId) ||
            (invocation.bindingId &&
                !capability.bindings.some(
                    ({ id, transport }) =>
                        id === invocation.bindingId &&
                        (!invocation.bindingTransport || transport === invocation.bindingTransport),
                ))
        ) {
            throw new SourceGatewayError("invalid_route", "Selected Source does not expose this binding");
        }
        if (
            invocation.expectedTarget &&
            canonicalizeIJson(invocation.expectedTarget) !== canonicalizeIJson(sourceTarget(route))
        ) {
            throw new SourceGatewayError("stale_route", "Source association changed before invocation");
        }
        if (
            (capability.access === "authenticated" && invocation.actor.kind === "anonymous") ||
            (capability.access === "admin" && ["anonymous", "user"].includes(invocation.actor.kind))
        ) {
            throw new SourceGatewayError("not_authorized", "Actor does not meet the Source capability access level");
        }
        const keyed = capability.behavior.effect === "command" && capability.behavior.idempotency === "keyed";
        if (intent === "invocation" && keyed !== Boolean(invocation.idempotencyKey)) {
            throw new SourceGatewayError("invalid_input", "Idempotency key disagrees with Source behavior");
        }
        if (invocation.metadataOnly && capability.output.type !== "binary") {
            throw new SourceGatewayError("invalid_input", "Metadata representation requires binary output");
        }
        if (
            invocation.actorCredential &&
            (invocation.sourceId !== "ulvia/cms.access" ||
                !["resolve-actor", "logout"].includes(capability.id) ||
                capability.access !== "public" ||
                capability.behavior.effect !== (capability.id === "logout" ? "command" : "query"))
        ) {
            throw new SourceGatewayError("invalid_input", "Actor credentials are restricted to Access");
        }
        if (
            !sourceCapabilityGranted(route.grants, {
                source: sourceTarget(route).source,
                requested: route.requested,
                owner: resolved.owner,
                installationId: route.selection.installationId,
                capabilityId: capability.id,
                effect: capability.behavior.effect,
                sensitive: capability.behavior.sensitive,
                access: capability.access,
            })
        ) {
            throw new SourceGatewayError("not_authorized", "Source capability grant is denied");
        }
        let origin: SourceGatewayRoute | undefined;
        if (invocation.actor.kind === "source") {
            origin =
                (await this.options.routes.resolve(this.options.scope, invocation.actor.source.sourceId)) ?? undefined;
            if (
                !origin ||
                canonicalizeIJson(origin.installation.installation.approval.source) !==
                    canonicalizeIJson(invocation.actor.source) ||
                origin.source.release.sourceId !== invocation.actor.source.sourceId ||
                origin.selection.installationId !== invocation.actor.installationId ||
                canonicalizeIJson(origin.selectionState) !== canonicalizeIJson(route.selectionState) ||
                !origin.source.release.requires.some(
                    (requirement) =>
                        requirement.sourceId === route.requested.sourceId &&
                        requirement.capabilityId === capability.id &&
                        satisfiesVersionRange(
                            route.requested.version,
                            parseVersionRange(requirement.versionRange, "$.requires.versionRange"),
                        ),
                )
            ) {
                throw new SourceGatewayError(
                    "not_authorized",
                    "Source caller has no exact selected machine dependency",
                );
            }
        }
        const prepared = Object.freeze({
            invocation,
            route,
            capability,
            owner: resolved.owner,
            ...(origin ? { origin } : {}),
        });
        await this.assertCurrent(prepared);
        return prepared;
    }
    async assertCurrent(value: SourceAuthorizedInvocation): Promise<void> {
        if (!(await this.options.authorize(value.invocation.actor, value.capability, value.route))) {
            throw new SourceGatewayError("not_authorized", "Current host grants deny this Source invocation");
        }
        const current = await Promise.all([
            this.options.routes.isCurrent(value.route),
            ...(value.origin ? [this.options.routes.isCurrent(value.origin)] : []),
        ]);
        if (current.some((value) => !value)) {
            throw new SourceGatewayError("stale_route", "Source selection, approval or caller authority changed");
        }
    }
    /** A command may replace the selection head itself. Its outcome still needs the exact original target and fresh grants. */
    async assertOutcomeCurrent(value: SourceAuthorizedInvocation): Promise<void> {
        try {
            await this.assertCurrent(value);
        } catch (error) {
            if (
                value.capability.behavior.effect !== "command" ||
                !(error instanceof SourceGatewayError) ||
                error.code !== "stale_route"
            ) {
                throw error;
            }
            await this.prepare({ ...value.invocation, expectedTarget: sourceTarget(value.route) });
        }
    }
}
