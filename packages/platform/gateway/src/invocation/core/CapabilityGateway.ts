import type { GatewaySchemaVersions } from "../interfaces/SchemaVersions";
import { resolveInvocationSchema, validateResolverResult } from "./validation/schemas";
import { validateSchemaEnvelope } from "@bernouy/ulvia-sources/language/resolution";
import type { GatewayAuthorityReads } from "./dispatch/GatewayAuthorityReads";
import type { GatewayDispatch } from "../interfaces/Dispatch";
import { prepareDispatch } from "./dispatch/prepareDispatch";
import { InvocationTracker } from "../observability/InvocationTracker";
import type { InvocationObserver, GatewayTracing } from "../observability/interfaces";
import { isTraceContext } from "@bernouy/logging";
import { DELEGATION_LIMITS } from "cms-gateway/access/delegation/limits";
import { delegationStream } from "./dispatch/delegationStream";
import type { CapabilityDefinition, ContractRelease } from "@bernouy/ulvia-sources/language";
import { capabilityBindings } from "@bernouy/ulvia-sources/language/bindings";
import { validateSchemaValue } from "@bernouy/ulvia-sources/language/schema";
import type { ProviderIdentityService } from "cms-gateway/identity/interfaces/ProviderIdentityService";
import type {
    GatewayActor,
    GatewayAccessProbe,
    GatewayInvocation,
    GatewayResult,
    GatewayRoute,
    GatewayRouteResolver,
    GatewayTransport,
} from "cms-gateway/invocation/interfaces/Invocation";
import {
    GatewayError,
    GatewayDispatchRejected,
    GatewayCommandNotStarted,
} from "cms-gateway/invocation/core/GatewayError";
import { resolveRoute } from "cms-gateway/invocation/core/resolveRoute";
import { snapshotInvocation } from "cms-gateway/invocation/core/snapshotInvocation";
import { validateResponse } from "cms-gateway/invocation/core/validation/response";
import type {
    GatewayCommandAuditEvent,
    GatewayCommandAuditStage,
    GatewayCommandAuditStore,
} from "cms-gateway/audit/interfaces/GatewayAudit";

import type { GatewayDelegationAuthority, DelegationTarget } from "cms-gateway/access/delegation/interfaces";

export interface CapabilityGatewayOptions {
    /** Host-owned correlation for one prepared invocation; never accepted from wire input. */
    readonly requestId?: () => string;
    /** Host invalidation after a command actually reached transport, including unknown outcomes. */
    readonly commandSettled?: (contractId: string, capabilityId: string) => void;
    readonly dispatch?: GatewayDispatch;
    /** The trusted dispatcher performs identity and durable start before its live preparation fence. */
    readonly dispatchCommandStart?: boolean;
    /** Trusted initial preparation shared only within this invocation; requires a live transport fence. */
    readonly prepareRoute?: (value: Pick<GatewayInvocation, "siteId" | "contractId" | "actor">) => Promise<{
        route: GatewayRoute | null;
        reads: GatewayAuthorityReads;
    }>;
    readonly observer?: InvocationObserver;
    readonly tracing?: GatewayTracing;
    readonly delegations?: GatewayDelegationAuthority;
    readonly routes: GatewayRouteResolver;
    readonly transport: GatewayTransport;
    /** Required host grant check, including view restrictions and site membership. */
    readonly authorize: (
        actor: GatewayActor,
        capability: CapabilityDefinition,
        route: GatewayRoute,
        reads?: GatewayAuthorityReads,
    ) => Promise<boolean>;
    readonly identities?: ProviderIdentityService;
    /** Required for command capabilities. Commands fail closed before dispatch when audit is unavailable. */
    readonly commandAudit?: GatewayCommandAuditStore;
    readonly schemaVersions?: GatewaySchemaVersions;
    readonly now?: () => string;
    readonly maxObservationAgeMs?: number;
    /**
     * The transport authorization boundary re-resolves and fences the exact
     * installation, release and capability immediately before dispatch.
     * Generic transports must leave this disabled.
     */
    readonly transportFencesRoute?: boolean;
}

type AuthorizedRoute = {
    route: GatewayRoute;
    reads?: GatewayAuthorityReads;
    instanceId: string;
    release: ContractRelease;
    capability: CapabilityDefinition;
};

export class CapabilityGateway implements GatewayAccessProbe {
    readonly #options: CapabilityGatewayOptions;

    constructor(options: CapabilityGatewayOptions) {
        if ((options.dispatch || options.prepareRoute) && !options.transportFencesRoute) {
            throw new TypeError("Prepared dispatch requires a live transport authority fence");
        }
        if (options.dispatchCommandStart && (!options.dispatch || !options.commandAudit)) {
            throw new TypeError("Combined command start requires a prepared dispatcher and command audit");
        }
        this.#options = options;
    }

    /** Checks the current route and host grant without calling the provider. */
    async assertAuthorized(value: Omit<GatewayInvocation, "input">): Promise<void> {
        await this.#authorizedRoute(value);
    }

    async resolveContract(value: { siteId: string; contractId: string }) {
        const route = await this.#options.routes.resolve(value.siteId, value.contractId);
        if (!route) {
            throw new GatewayError("not_selected", "site has no selected release for this contract");
        }
        return route.requestedRelease.admission;
    }

    async invoke(value: GatewayInvocation): Promise<GatewayResult> {
        const requestId = this.#options.requestId?.() ?? crypto.randomUUID();
        const parent = isTraceContext(value?.trace) ? value.trace : this.#options.tracing?.current();
        const trace = {
            traceId: parent?.traceId ?? requestId,
            spanId: requestId,
            ...(parent ? { parentSpanId: parent.spanId } : {}),
        };
        const tracker = new InvocationTracker(this.#options.observer, trace, value);
        const operation = async () => {
            try {
                return tracker.result(await this.#invoke(value, requestId, tracker), value.metadataOnly);
            } catch (error) {
                tracker.failed(error);
                throw error;
            }
        };
        return this.#options.tracing ? this.#options.tracing.run(trace, operation) : operation();
    }

    async #invoke(value: GatewayInvocation, requestId: string, tracker: InvocationTracker): Promise<GatewayResult> {
        let invocation = snapshotInvocation(value);
        const started = Date.now();
        let delegated: DelegationTarget | undefined;
        let rootRequestId: string | undefined;
        if (invocation.delegationTicket) {
            if (invocation.actor.kind !== "provider" || !this.#options.delegations) {
                throw new GatewayError("not_authorized", "delegation authority is unavailable");
            }
            delegated = {
                siteId: invocation.siteId,
                ticket: invocation.delegationTicket,
                sourceInstallationId: invocation.actor.installationId,
                sourceCredentialFingerprint: invocation.actor.credentialFingerprint,
                contractId: invocation.contractId,
                capabilityId: invocation.capabilityId,
            };
            const checked = await this.#options.delegations.check(delegated);
            invocation = { ...invocation, actor: checked.actor };
            rootRequestId = checked.rootRequestId;
        }
        const { route, instanceId, release, capability, reads } = await this.#authorizedRoute(
            invocation,
            false,
            tracker,
        );
        const expected = invocation.expectedTarget;
        const installed = route.installation.installation;
        if (
            expected &&
            (expected.installationId !== installed.id ||
                expected.endpoint !== installed.endpoint ||
                expected.accountId !== installed.accountId ||
                expected.instanceId !== route.installation.observation?.report.instanceId ||
                (expected.version !== undefined && expected.version !== release.version) ||
                (expected.digest !== undefined && expected.digest !== route.requestedRelease.admission.digest))
        ) {
            throw new GatewayError("stale_route", "Selected Provider no longer matches the resource association");
        }
        assertActorCredentialTarget(invocation, capability);
        const input = snapshotInput(invocation.input, capability);
        const resolvedInput = await resolveInvocationSchema(
            capability.input,
            input,
            input,
            release,
            invocation,
            (call) => this.invoke(call),
            {
                route,
                routes: this.#options.routes,
                now: this.#now(),
                maxObservationAgeMs: this.#options.maxObservationAgeMs ?? 60000,
            },
        );
        if (resolvedInput !== capability.input) {
            snapshotInput(input, { ...capability, input: resolvedInput as typeof capability.input });
        }
        if (resolvedInput !== capability.input && !(await this.#options.routes.isCurrent(route))) {
            throw new GatewayError("stale_route", "Selection changed during schema resolution");
        }
        tracker.update({
            requestBytes:
                invocation.binaryBody?.contentLength ?? new TextEncoder().encode(JSON.stringify(input)).byteLength,
        });
        const isCommand = capability.behavior.effect === "command";
        // Preserve command audit semantics: an identity failure precedes the command's started event.
        const combinedStart = isCommand && this.#options.dispatchCommandStart;
        const commandSubjectId =
            isCommand && !combinedStart
                ? await this.#providerSubjectId(invocation.actor, capability, route)
                : undefined;
        if (isCommand && !this.#options.transportFencesRoute && !(await this.#options.routes.isCurrent(route))) {
            throw new GatewayError("stale_route", "installation changed while resolving actor identity");
        }
        // Cached policy only avoids unnecessary control calls; issuance revalidates live authority.
        const delegationSource = route.manifest.admission.manifest.implementations.some(
            (implementation) =>
                implementation.contractId === route.selection.contractId &&
                implementation.version === route.selection.version &&
                implementation.digest === route.selection.digest &&
                implementation.delegation?.sources.some((source) => source === "*" || source === capability.id),
        );
        const startEvent = isCommand
            ? commandAuditEvent(invocation, route, requestId, this.#now(), "started")
            : undefined;
        if (isCommand && !combinedStart) {
            await this.#auditCommand(startEvent!, requestId, false);
        }
        let result: GatewayResult;
        let delegation: Awaited<ReturnType<GatewayDelegationAuthority["issue"]>> = null;
        let streamed = false;
        let dispatched = false;
        const closeDelegation = async () => {
            if (delegation) {
                try {
                    await this.#options.delegations!.close({
                        siteId: invocation.siteId,
                        ticket: delegation.ticket,
                        requestId,
                    });
                } catch {
                    /* Expiry remains the fallback if the authority becomes unavailable. */
                }
            }
        };
        try {
            const prepared = this.#options.dispatch
                ? { subjectId: commandSubjectId, delegation: null }
                : await prepareDispatch(
                      () =>
                          isCommand
                              ? Promise.resolve(commandSubjectId)
                              : this.#providerSubjectId(invocation.actor, capability, route),
                      async () => {
                          if (delegated && !this.#options.transportFencesRoute) {
                              await this.#options.delegations!.check(
                                  delegated,
                                  true,
                                  invocation.binaryBody
                                      ? (invocation.binaryBody.contentLength ?? DELEGATION_LIMITS.requestBytes + 1)
                                      : new TextEncoder().encode(JSON.stringify(input)).length,
                              );
                          } else if (
                              !delegated &&
                              this.#options.delegations &&
                              delegationSource &&
                              (invocation.actor.kind === "anonymous" ||
                                  invocation.actor.kind === "user" ||
                                  invocation.actor.kind === "administrator")
                          ) {
                              return this.#options.delegations.issue({
                                  siteId: invocation.siteId,
                                  requestId,
                                  installationId: route.selection.installationId,
                                  contractId: invocation.contractId,
                                  version: release.version,
                                  digest: route.selection.digest,
                                  capabilityId: capability.id,
                                  actor: invocation.actor,
                                  deadline: started + DELEGATION_LIMITS.rootDeadlineMs,
                              });
                          }
                          return null;
                      },
                      (root) =>
                          this.#options.delegations!.close({
                              siteId: invocation.siteId,
                              ticket: root.ticket,
                              requestId,
                          }),
                  );
            delegation = prepared.delegation;
            const subjectId = prepared.subjectId;
            if (!this.#options.transportFencesRoute && !(await this.#options.routes.isCurrent(route))) {
                throw new GatewayError("stale_route", "installation changed during dispatch preparation");
            }
            tracker.enter("dispatch");
            const send = this.#options.dispatch
                ? async (request: Parameters<GatewayTransport["send"]>[0]) => {
                      const dispatched = await this.#options.dispatch!(request, {
                          route,
                          ...(combinedStart
                              ? {
                                    commandStart: {
                                        providerId: route.installation.installation.providerId,
                                        identityRequired:
                                            capability.access !== "public" ||
                                            (capability.output.type === "binary" &&
                                                Boolean(capability.output.resource)),
                                        event: startEvent!,
                                    },
                                }
                              : {}),
                          actor: invocation.actor,
                          deadline: started + DELEGATION_LIMITS.rootDeadlineMs,
                      });
                      delegation = dispatched.delegation;
                      return dispatched.response;
                  }
                : (request: Parameters<GatewayTransport["send"]>[0]) =>
                      this.#options.transport.sendForGateway
                          ? this.#options.transport.sendForGateway(request)
                          : this.#options.transport.send(request);
            const response = await send({
                onDispatch: () => {
                    dispatched = true;
                },
                ...(reads ? { authorityReads: reads } : {}),
                trace: this.#options.tracing?.current() ?? {
                    traceId: invocation.trace?.traceId ?? requestId,
                    spanId: requestId,
                    ...(invocation.trace ? { parentSpanId: invocation.trace.spanId } : {}),
                },
                requestId,
                ...(delegation ? { delegation } : {}),
                ...(delegated
                    ? {
                          delegated: {
                              ticket: delegated.ticket,
                              sourceInstallationId: delegated.sourceInstallationId,
                              credentialFingerprint: delegated.sourceCredentialFingerprint,
                          },
                          sourceInstallationId: delegated.sourceInstallationId,
                          rootRequestId,
                      }
                    : {}),
                instanceId,
                installationId: route.installation.installation.id,
                endpoint: route.installation.installation.endpoint,
                providerTokenRef: route.installation.installation.providerTokenRef,
                release,
                capability,
                ...(invocation.bindingId ? { bindingId: invocation.bindingId } : {}),
                ...(invocation.bindingTransport ? { bindingTransport: invocation.bindingTransport } : {}),
                ...(invocation.metadataOnly ? { metadataOnly: true } : {}),
                input,
                ...(invocation.requestContext ? { requestContext: invocation.requestContext } : {}),
                ...(invocation.signal && !isCommand ? { signal: invocation.signal } : {}),
                ...(invocation.binaryBody ? { binaryBody: invocation.binaryBody } : {}),
                ...(subjectId ? { subjectId } : {}),
                ...(capability.output.type === "binary" &&
                capability.output.resource &&
                (invocation.actor.kind === "anonymous" ||
                    invocation.actor.kind === "user" ||
                    invocation.actor.kind === "administrator")
                    ? { actorKind: invocation.actor.kind }
                    : {}),
                ...(invocation.eventCausation ? { eventCausation: invocation.eventCausation } : {}),
                ...(invocation.actor.kind === "system" ? { systemServiceId: invocation.actor.serviceId } : {}),
                ...(invocation.actor.kind === "provider"
                    ? {
                          sourceInstallationId: invocation.actor.installationId,
                          sourceCredentialFingerprint: invocation.actor.credentialFingerprint,
                      }
                    : {}),
                ...(invocation.idempotencyKey ? { idempotencyKey: invocation.idempotencyKey } : {}),
                ...(invocation.actorCredential ? { actorCredential: invocation.actorCredential } : {}),
            });
            if (!this.#options.transportFencesRoute && !(await this.#options.routes.isCurrent(route))) {
                throw new GatewayError("stale_route", "selection or installation changed during invocation");
            }
            tracker.enter("validation");
            const outputSchema =
                !response.errorCode && capability.behavior.execution === "sync"
                    ? await resolveInvocationSchema(
                          capability.output,
                          response.output,
                          input,
                          release,
                          invocation,
                          (call) => this.invoke(call),
                          {
                              route,
                              routes: this.#options.routes,
                              now: this.#now(),
                              maxObservationAgeMs: this.#options.maxObservationAgeMs ?? 60000,
                          },
                      )
                    : capability.output;
            result = validateResponse(
                { ...capability, output: outputSchema },
                response,
                requestId,
                invocation.metadataOnly,
            );
            if (result.kind === "success") {
                const descriptor = validateResolverResult(capability, input, result.output);
                if (descriptor) {
                    if (!this.#options.schemaVersions) {
                        throw new GatewayError(
                            "invalid_provider_response",
                            "A CMS schema version authority is required",
                        );
                    }
                    await this.#options.schemaVersions.seal({
                        actor: invocation.actor,
                        descriptor,
                        target: {
                            installationId: route.selection.installationId,
                            contractId: invocation.contractId,
                            capabilityId: capability.id,
                            version: release.version,
                            digest: route.requestedRelease.admission.digest,
                            endpoint: route.installation.installation.endpoint,
                            accountId: route.installation.installation.accountId,
                            instanceId: route.installation.observation!.report.instanceId,
                        },
                    });
                }
            }
            if (isCommand) {
                await this.#auditCommand(
                    commandAuditEvent(
                        invocation,
                        route,
                        requestId,
                        this.#now(),
                        result.kind === "declared-error" ? "declared-error" : "completed",
                        result.status,
                        result.kind === "declared-error" ? result.errorCode : undefined,
                    ),
                    requestId,
                    true,
                );
            }
            if (delegation && result.kind === "binary" && !invocation.metadataOnly) {
                result = { ...result, stream: delegationStream(result.stream, closeDelegation) };
                streamed = true;
            }
        } catch (error) {
            if (combinedStart && error instanceof GatewayCommandNotStarted) {
                throw error.cause;
            }
            if (error instanceof GatewayDispatchRejected) {
                if (isCommand) {
                    await this.#auditCommand(
                        commandAuditEvent(
                            invocation,
                            route,
                            requestId,
                            this.#now(),
                            "rejected",
                            error.code === "rate_limited" ? 429 : 403,
                            error.code,
                        ),
                        requestId,
                        false,
                    );
                }
                throw error;
            }
            if (isCommand) {
                await this.#auditOutcomeUnknown(invocation, route, requestId);
                throw new GatewayError(
                    "outcome_unknown",
                    "provider command may have completed; reconcile using the request ID before retrying",
                    requestId,
                );
            }
            if (
                error instanceof GatewayError ||
                (error instanceof Error && "code" in error && error.code === "SCHEMA_VERSION_CONFLICT")
            ) {
                throw error;
            }
            throw new GatewayError("transport_failure", "provider transport failed");
        } finally {
            if (isCommand && dispatched) {
                this.#options.commandSettled?.(invocation.contractId, capability.id);
            }
            if (!streamed) {
                await closeDelegation();
            }
        }
        return result;
    }

    #now(): string {
        return (this.#options.now ?? (() => new Date().toISOString()))();
    }

    async #auditCommand(event: GatewayCommandAuditEvent, requestId: string, dispatched: boolean): Promise<void> {
        if (!this.#options.commandAudit) {
            throw new GatewayError(
                dispatched ? "outcome_unknown" : "transport_failure",
                dispatched
                    ? "provider command completed but its audit outcome could not be recorded"
                    : "provider command audit is unavailable; command was not dispatched",
                requestId,
            );
        }
        try {
            await this.#options.commandAudit.append(event);
        } catch {
            throw new GatewayError(
                dispatched ? "outcome_unknown" : "transport_failure",
                dispatched
                    ? "provider command completed but its audit outcome could not be recorded"
                    : "provider command audit is unavailable; command was not dispatched",
                requestId,
            );
        }
    }

    async #auditOutcomeUnknown(invocation: GatewayInvocation, route: GatewayRoute, requestId: string): Promise<void> {
        try {
            await this.#options.commandAudit?.append(
                commandAuditEvent(invocation, route, requestId, this.#now(), "outcome-unknown"),
            );
        } catch {
            // Preserve the original unknown outcome. Audit recovery can reconcile the durable start event by request ID.
        }
    }

    async #authorizedRoute(
        value: Omit<GatewayInvocation, "input">,
        verifyCurrent = true,
        tracker?: InvocationTracker,
    ): Promise<AuthorizedRoute> {
        tracker?.enter("resolution");
        const prepared =
            !verifyCurrent && this.#options.prepareRoute
                ? await this.#options.prepareRoute({
                      siteId: value.siteId,
                      contractId: value.contractId,
                      actor: value.actor,
                  })
                : undefined;
        if (prepared && prepared.reads.siteId !== value.siteId) {
            throw new GatewayError("invalid_route", "prepared route belongs to another site");
        }
        const route = prepared ? prepared.route : await this.#options.routes.resolve(value.siteId, value.contractId);
        if (!route) {
            throw new GatewayError("not_selected", "site has no selected release for this contract");
        }
        const capabilityRelease = resolveRoute(
            route,
            value.siteId,
            value.contractId,
            (this.#options.now ?? (() => new Date().toISOString()))(),
            this.#options.maxObservationAgeMs ?? 60_000,
        );
        const instanceId = route.installation.observation?.report.instanceId;
        if (!instanceId) {
            throw new GatewayError("invalid_route", "provider observation has no invocation audience");
        }
        const capability = capabilityRelease.capabilities.find((item) => item.id === value.capabilityId);
        if (!capability) {
            throw new GatewayError("invalid_route", "selected release does not define this capability");
        }
        if (
            value.bindingId &&
            !capabilityBindings(capability).some(
                (binding) =>
                    binding.id === value.bindingId &&
                    (!value.bindingTransport || binding.transport === value.bindingTransport),
            )
        ) {
            throw new GatewayError("invalid_route", "selected release does not define this binding");
        }
        if (value.bindingTransport && !value.bindingId) {
            throw new GatewayError("invalid_route", "binding transport requires a binding ID");
        }
        tracker?.update({ installationId: route.selection.installationId, version: capabilityRelease.version });
        tracker?.enter("authorization");
        checkBinaryBody(value.binaryBody, capability);
        if (value.metadataOnly && capability.output.type !== "binary") {
            throw new GatewayError("invalid_input", "metadata representation requires a binary output");
        }
        const keyed = capability.behavior.effect === "command" && capability.behavior.idempotency === "keyed";
        if (keyed && !value.idempotencyKey) {
            throw new GatewayError("invalid_input", "keyed commands require an idempotency key");
        }
        if (!keyed && value.idempotencyKey) {
            throw new GatewayError("invalid_input", "idempotency keys are accepted only by keyed commands");
        }
        checkAccess(value.actor, capability);
        if (!(await this.#options.authorize(value.actor, capability, route, prepared?.reads))) {
            throw new GatewayError("not_authorized", "host grant denied this capability");
        }
        if (verifyCurrent && !(await this.#options.routes.isCurrent(route))) {
            throw new GatewayError("stale_route", "selection or installation changed during access check");
        }
        return {
            route,
            instanceId,
            release: capabilityRelease,
            capability,
            ...(prepared ? { reads: prepared.reads } : {}),
        };
    }

    async #providerSubjectId(
        actor: GatewayActor,
        capability: CapabilityDefinition,
        route: GatewayRoute,
    ): Promise<string | undefined> {
        if (
            (capability.access !== "authenticated" &&
                capability.access !== "admin" &&
                !(capability.output.type === "binary" && capability.output.resource)) ||
            (actor.kind !== "user" && actor.kind !== "administrator")
        ) {
            return undefined;
        }
        if (!this.#options.identities) {
            throw new GatewayError("not_authorized", "provider identity service is unavailable");
        }
        return this.#options.identities.getOrCreate(
            { providerId: route.installation.installation.providerId },
            actor.subjectId,
        );
    }
}

function assertActorCredentialTarget(invocation: GatewayInvocation, capability: CapabilityDefinition): void {
    if (!invocation.actorCredential) {
        return;
    }
    if (
        invocation.contractId !== "ulvia/cms.access" ||
        !["resolve-actor", "logout"].includes(invocation.capabilityId) ||
        capability.access !== "public" ||
        capability.behavior.effect !== (invocation.capabilityId === "logout" ? "command" : "query")
    ) {
        throw new GatewayError("invalid_input", "actor credentials are restricted to Access resolution and logout");
    }
}

function checkAccess(actor: GatewayActor, capability: CapabilityDefinition): void {
    if (actor.kind === "provider" || actor.kind === "system") {
        return;
    }
    if (
        (capability.access === "authenticated" && actor.kind === "anonymous") ||
        (capability.access === "admin" && actor.kind !== "administrator")
    ) {
        throw new GatewayError("not_authorized", "actor does not meet the capability access level");
    }
}

function checkBinaryBody(body: GatewayInvocation["binaryBody"], capability: CapabilityDefinition): void {
    const binary = Object.entries(capability.input.properties).find(([, schema]) => schema.type === "binary");
    if (!binary) {
        if (body) {
            throw new GatewayError("invalid_input", "capability does not accept binary input");
        }
        return;
    }
    if (!body && capability.input.required.includes(binary[0])) {
        throw new GatewayError("invalid_input", "capability requires binary input");
    }
    if (
        body &&
        body.contentLength !== undefined &&
        binary[1].type === "binary" &&
        body.contentLength > binary[1].maxBytes
    ) {
        throw new GatewayError("invalid_input", "binary input exceeds the capability limit");
    }
}

function snapshotInput(value: unknown, capability: CapabilityDefinition): Readonly<Record<string, unknown>> {
    try {
        const input = value as Readonly<Record<string, unknown>>;
        const binaryProperties = Object.entries(capability.input.properties)
            .filter(([, schema]) => schema.type === "binary")
            .map(([name]) => name);
        if (binaryProperties.length === 0) {
            validateSchemaEnvelope(capability.input, value);
            return input;
        }
        if (!value || typeof value !== "object" || Array.isArray(value)) {
            throw new TypeError("input must be an object");
        }
        const required = capability.input.required.filter((name) => !binaryProperties.includes(name));
        const properties = Object.fromEntries(
            Object.entries(capability.input.properties).filter(([name]) => !binaryProperties.includes(name)),
        );
        validateSchemaValue({ ...capability.input, properties, required }, value);
        return input;
    } catch (cause) {
        throw new GatewayError("invalid_input", "input violates the selected capability schema", undefined, { cause });
    }
}

function commandAuditEvent(
    invocation: GatewayInvocation,
    route: GatewayRoute,
    requestId: string,
    occurredAt: string,
    stage: GatewayCommandAuditStage,
    status?: number,
    errorCode?: string,
): GatewayCommandAuditEvent {
    return Object.freeze({
        id: crypto.randomUUID(),
        requestId,
        occurredAt,
        siteId: invocation.siteId,
        installationId: route.installation.installation.id,
        contractId: invocation.contractId,
        capabilityId: invocation.capabilityId,
        actorKind: invocation.actor.kind,
        ...(invocation.actor.kind === "user" || invocation.actor.kind === "administrator"
            ? { actorSubjectId: invocation.actor.subjectId }
            : {}),
        stage,
        ...(status === undefined ? {} : { status }),
        ...(errorCode === undefined ? {} : { errorCode }),
    });
}
