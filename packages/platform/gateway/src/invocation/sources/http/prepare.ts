import { compileHttpBinding } from "@bernouy/ulvia-sources/language/bindings";
import { parseSourceInvocationClaims } from "cms-gateway/protocol/source/claims";
import { snapshotRequestContext } from "cms-gateway/protocol/http/requestContext";
import type { SourceTransportRequest } from "./interfaces";
import { SourceGatewayError } from "../errors";
import { sourceInvocationInput } from "../core/input";

/** Snapshot all serializable inputs before the network can await DNS or host authority. */
export function prepareSourceHttpRequest(value: SourceTransportRequest, nowSeconds: number) {
    const route = value.route;
    const resolved = route.capabilities.find(({ definition }) => definition.id === value.capabilityId);
    const definition = resolved?.definition.bindings.find(
        ({ id, transport }) =>
            (value.bindingId === undefined || id === value.bindingId) &&
            transport === "http" &&
            (value.bindingTransport === undefined || value.bindingTransport === transport),
    );
    if (!resolved || !definition || definition.transport !== "http") {
        throw new SourceGatewayError("invalid_input", "Selected Source does not expose this exact HTTP binding");
    }
    let binding = compileHttpBinding(resolved.definition, definition);
    if (value.metadataOnly) {
        if (binding.method !== "GET" || resolved.definition.output.type !== "binary") {
            throw new SourceGatewayError("invalid_input", "Source metadata requests require a binary GET binding");
        }
        binding = {
            ...binding,
            method: "HEAD",
            response: {
                ...binding.response,
                contentTypes: [],
                errorEnvelope: {
                    kind: "headers",
                    encoding: "json-percent",
                    codeHeader: "x-ulvia-error-code",
                    requestIdHeader: "x-ulvia-request-id",
                },
            },
        };
    }
    const keyed =
        resolved.definition.behavior.effect === "command" && resolved.definition.behavior.idempotency === "keyed";
    if (
        (keyed && !value.idempotencyKey) ||
        (!keyed && value.idempotencyKey) ||
        (value.idempotencyKey !== undefined && !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(value.idempotencyKey))
    ) {
        throw new SourceGatewayError("invalid_input", "Source command idempotency key disagrees with its behavior");
    }
    if (
        value.actorCredential &&
        (route.requested.sourceId !== "ulvia/cms.access" ||
            !["resolve-actor", "logout"].includes(value.capabilityId) ||
            resolved.definition.access !== "public" ||
            resolved.definition.behavior.effect !== (value.capabilityId === "logout" ? "command" : "query"))
    ) {
        throw new SourceGatewayError(
            "invalid_input",
            "Actor credentials are restricted to Access resolution and logout",
        );
    }
    const expiresAt =
        value.leaseExpiresAt === undefined
            ? nowSeconds + 30
            : Math.min(nowSeconds + 30, Math.floor(value.leaseExpiresAt / 1000));
    if (
        value.leaseExpiresAt !== undefined &&
        (!Number.isSafeInteger(value.leaseExpiresAt) ||
            value.leaseExpiresAt > 8_640_000_000_000_000 ||
            expiresAt <= nowSeconds)
    ) {
        throw new SourceGatewayError("not_authorized", "Parent Source invocation lease expired before preparation");
    }
    if (value.delegation && !Number.isSafeInteger(value.delegation.expiresAt)) {
        throw new TypeError("Invalid Source delegation deadline");
    }
    const claims = parseSourceInvocationClaims({
        protocol: "ulvia-source-invocation/v1",
        requestId: value.requestId,
        instanceId: route.instanceId,
        siteId: route.siteId,
        runtimeInstanceId: route.installation.installation.runtimeInstanceId,
        accountId: route.installation.installation.accountId,
        installationId: route.selection.installationId,
        authorityDigest: route.installation.authorityDigest,
        source: {
            sourceId: route.source.release.sourceId,
            version: route.source.release.version,
            digest: route.source.digest,
        },
        requested: route.requested,
        capabilityId: resolved.definition.id,
        binding: { id: definition.id, transport: "http" },
        actor: value.actor,
        issuedAt: nowSeconds,
        expiresAt,
        ...(value.trace ? { trace: value.trace } : {}),
        ...(value.eventCausation ? { eventCausation: value.eventCausation } : {}),
        ...(value.origin ? { origin: value.origin } : {}),
        ...(value.rootRequestId ? { rootRequestId: value.rootRequestId } : {}),
        ...(value.connectionId ? { connectionId: value.connectionId } : {}),
        // The ledger uses milliseconds, while the signed transport deadline rounds down to seconds.
        ...(value.delegation
            ? { delegation: { ...value.delegation, expiresAt: Math.min(value.delegation.expiresAt, expiresAt * 1000) } }
            : {}),
    });
    return Object.freeze({
        endpoint: route.installation.installation.endpoint,
        capability: resolved.definition,
        binding,
        ...sourceInvocationInput(resolved.definition, value),
        claims,
        credentialRef: route.installation.installation.credentialRef,
        ...(value.binaryBody ? { binaryBody: Object.freeze({ ...value.binaryBody }) } : {}),
        ...(value.signal ? { signal: value.signal } : {}),
        ...(value.onDispatch ? { onDispatch: value.onDispatch } : {}),
        ...(value.authorizeDispatch ? { authorizeDispatch: value.authorizeDispatch } : {}),
        ...(value.requestContext ? { requestContext: snapshotRequestContext(value.requestContext) } : {}),
        ...(value.idempotencyKey ? { idempotencyKey: value.idempotencyKey } : {}),
        ...(value.actorCredential ? { actorCredential: Object.freeze({ ...value.actorCredential }) } : {}),
        requestId: claims.requestId,
    });
}
