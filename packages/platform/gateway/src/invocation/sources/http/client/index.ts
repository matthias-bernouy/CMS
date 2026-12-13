import { resolveSource, sourceMetadata } from "@bernouy/ulvia-sources";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { SourceGatewayClientOptions, SourceGatewayClient, SourceClientInvocationOptions } from "./interfaces";
import { SourceGatewayClientError } from "./interfaces";
import { identifier } from "cms-gateway/protocol/source/fields";
import { parseReturnConnection, returnConnectionOwner } from "./connections/records";
import { prepareSourceClientCall } from "./prepare";
import { sourceClientWire } from "./network";
import { readSourceClientResponse } from "./response";
import { withAbort } from "cms-gateway/invocation/http/transport/withAbort";
import { resolveHttpAddresses } from "cms-gateway/invocation/node-http/resolveAddresses";
import { selectGatewayAddress } from "cms-gateway/invocation/node-http/addressPolicy";
import { sendPinnedHttpRequest } from "cms-gateway/invocation/node-http/nodeHttpRequest";
import { MAX_GATEWAY_JSON_BYTES } from "cms-gateway/invocation/core/snapshotInvocation";

/** Bind one verified target API and one scoped return installation. No retry or predecessor projection exists. */
export async function createSourceGatewayClient(value: SourceGatewayClientOptions): Promise<SourceGatewayClient> {
    const source = sourceMetadata(value.source);
    const installationId = identifier(value.installationId);
    if (
        typeof value.connections?.get !== "function" ||
        typeof value.sources?.get !== "function" ||
        (value.allowPrivateAddresses !== undefined && typeof value.allowPrivateAddresses !== "boolean") ||
        (value.now !== undefined && typeof value.now !== "function") ||
        (value.resolveAddresses !== undefined && typeof value.resolveAddresses !== "function") ||
        (value.sendPinned !== undefined && typeof value.sendPinned !== "function")
    ) {
        throw new TypeError("Native Source client requires scoped connections and a target release reader");
    }
    const get = value.connections.get.bind(value.connections);
    const sources = Object.freeze({ get: value.sources.get.bind(value.sources) });
    const resolve = value.resolveAddresses ?? resolveHttpAddresses;
    const send = value.sendPinned ?? sendPinnedHttpRequest;
    const clock = value.now ?? Date.now;
    const now = () => {
        const current = clock();
        if (!Number.isSafeInteger(current) || current < 0 || current > 8_640_000_000_000_000) {
            throw new TypeError("Invalid native Source client clock");
        }
        return current;
    };
    const allowPrivate = value.allowPrivateAddresses ?? false;
    const firstByteTimeoutMs = timeout(value.firstByteTimeoutMs ?? 15_000);
    const inactivityTimeoutMs = timeout(value.inactivityTimeoutMs ?? 15_000);
    const target = await resolveSource(sources, source);
    const read = async () => {
        const row = await get(installationId);
        if (!row) {
            throw new SourceGatewayClientError("gateway", "not_authorized", false);
        }
        const owner = returnConnectionOwner(row.owner);
        const state = parseReturnConnection(canonicalizeIJson(row), owner, allowPrivate);
        if (state.status !== "active" || state.installationId !== installationId) {
            throw new TypeError("Native Source client received a foreign return installation");
        }
        return state;
    };
    return Object.freeze({
        async invoke(capabilityId: string, input: unknown, options: SourceClientInvocationOptions) {
            const call = prepareSourceClientCall(target, capabilityId, input, options, now());
            const abort = new AbortController();
            const signal = call.signal ? AbortSignal.any([call.signal, abort.signal]) : abort.signal;
            const firstByteTimeout = setTimeout(
                () => abort.abort(new DOMException("Gateway response timed out", "TimeoutError")),
                firstByteTimeoutMs,
            );
            let dispatched = false;
            let response: Response | undefined;
            try {
                signal.throwIfAborted();
                const connection = await withAbort(read, signal);
                const wire = sourceClientWire(target, call, connection);
                const origin = new URL(wire.origin);
                const addresses = await withAbort(() => resolve(origin.hostname.replace(/^\[|\]$/gu, "")), signal);
                if (!Array.isArray(addresses) || addresses.length > 64) {
                    throw new TypeError("Native Gateway DNS result exceeds its address bound");
                }
                const selected = selectGatewayAddress(origin, addresses, allowPrivate);
                const address = Object.freeze({ address: selected.address, family: selected.family });
                if (
                    canonicalizeIJson(await withAbort(read, signal)) !== canonicalizeIJson(connection) ||
                    (call.delegation && call.delegation.expiresAt <= now())
                ) {
                    throw new SourceGatewayClientError("gateway", "not_authorized", false);
                }
                signal.throwIfAborted();
                dispatched = true;
                response = await withAbort(async () => {
                    const result = await send({
                        url: new URL(wire.pathAndQuery, wire.origin),
                        address,
                        method: wire.method,
                        headers: wire.headers,
                        maxBodyBytes: call.bodyLimit,
                        signal,
                        ...(wire.body === undefined ? {} : { body: wire.body }),
                    });
                    if (signal.aborted) {
                        void result.body?.cancel(signal.reason).catch(() => undefined);
                        throw signal.reason;
                    }
                    return result;
                }, signal);
                return await readSourceClientResponse(call, wire, response, {
                    abort,
                    signal,
                    firstByteTimeout,
                    inactivityTimeoutMs,
                    maxResponseBytes: MAX_GATEWAY_JSON_BYTES,
                    maxBinaryResponseBytes: 10 * 1024 * 1024 * 1024,
                });
            } catch (error) {
                void response?.body?.cancel(error).catch(() => undefined);
                if (call.binaryBody && !call.binaryBody.stream.locked) {
                    void call.binaryBody.stream.cancel(error).catch(() => undefined);
                }
                abort.abort(error);
                if (error instanceof SourceGatewayClientError) {
                    throw error;
                }
                const command = call.capability.behavior.effect === "command";
                const rawId = response?.headers.get("x-ulvia-request-id");
                const requestId =
                    rawId && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(rawId) ? rawId : undefined;
                throw new SourceGatewayClientError(
                    response ? "invalid_response" : "transport",
                    command && dispatched
                        ? "outcome_unknown"
                        : response
                          ? "invalid_source_response"
                          : "transport_failure",
                    !command && !response,
                    response?.status,
                    undefined,
                    requestId,
                );
            } finally {
                clearTimeout(firstByteTimeout);
            }
        },
    });
}
function timeout(value: number) {
    if (!Number.isSafeInteger(value) || value < 1 || value > 120_000) {
        throw new TypeError("Native Source client deadline must be between 1 ms and 120 seconds");
    }
    return value;
}
