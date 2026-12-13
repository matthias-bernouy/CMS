import type { ResolvedSource } from "@bernouy/ulvia-sources";
import type { SourceClientInvocationOptions } from "./interfaces";
import { compileHttpBinding } from "@bernouy/ulvia-sources/language/bindings";
import { sourceInvocationInput } from "../../core/input";
import { snapshotRequestContext } from "cms-gateway/protocol/http/requestContext";
import { fields, snapshot } from "cms-gateway/protocol/source/fields";
import { sourceDelegationHash } from "cms-gateway/access/sources/core/records";

/** Capture domain input and call intent before reading credentials or awaiting DNS. */
export function prepareSourceClientCall(
    target: ResolvedSource,
    capabilityId: string,
    input: unknown,
    options: SourceClientInvocationOptions,
    now: number,
) {
    if (
        !options ||
        (Object.getPrototypeOf(options) !== Object.prototype && Object.getPrototypeOf(options) !== null) ||
        !Object.hasOwn(options, "authority") ||
        Object.values(Object.getOwnPropertyDescriptors(options)).some((field) => !Object.hasOwn(field, "value")) ||
        Object.keys(options).some(
            (key) =>
                ![
                    "authority",
                    "delegation",
                    "bindingId",
                    "idempotencyKey",
                    "binaryBody",
                    "requestContext",
                    "metadataOnly",
                    "signal",
                ].includes(key),
        )
    ) {
        throw new TypeError("Invalid native Source client call options");
    }
    let delegation: Readonly<{ ticket: string; expiresAt: number }> | undefined;
    if (options.authority === "delegated") {
        const row = fields(snapshot(options.delegation), ["ticket", "expiresAt"]);
        if (typeof row.ticket !== "string") {
            throw new TypeError("Invalid native Source delegation ticket");
        }
        sourceDelegationHash(row.ticket);
        if (
            !Number.isSafeInteger(row.expiresAt) ||
            (row.expiresAt as number) <= now ||
            (row.expiresAt as number) > 8_640_000_000_000_000
        ) {
            throw new TypeError("Native Source delegation is missing or expired");
        }
        delegation = Object.freeze({ ticket: row.ticket as string, expiresAt: row.expiresAt as number });
    } else if (options.authority !== "source" || Object.hasOwn(options, "delegation")) {
        throw new TypeError("Native Source client requires explicit source or delegated authority");
    }
    if (
        (options.signal !== undefined && !(options.signal instanceof AbortSignal)) ||
        (options.metadataOnly !== undefined && typeof options.metadataOnly !== "boolean")
    ) {
        throw new TypeError("Invalid native Source client signal or metadata intent");
    }
    const capability = target.capabilities.find(({ definition }) => definition.id === capabilityId)?.definition;
    const definition = capability?.bindings.find(
        (binding) =>
            binding.transport === "http" && (options.bindingId === undefined || binding.id === options.bindingId),
    );
    if (!capability || !definition || definition.transport !== "http") {
        throw new TypeError("Native Source target does not expose the requested HTTP binding");
    }
    let binding = compileHttpBinding(capability, definition);
    if (options.metadataOnly) {
        if (binding.method !== "GET" || capability.output.type !== "binary") {
            throw new TypeError("Native Source metadata requests require a binary GET");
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
    const keyed = capability.behavior.effect === "command" && capability.behavior.idempotency === "keyed";
    if (
        (keyed && !options.idempotencyKey) ||
        (!keyed && options.idempotencyKey !== undefined) ||
        (options.idempotencyKey !== undefined && !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(options.idempotencyKey))
    ) {
        throw new TypeError("Native Source client idempotency key disagrees with the capability");
    }
    if (
        options.binaryBody &&
        (Object.values(Object.getOwnPropertyDescriptors(options.binaryBody)).some(
            (field) => !Object.hasOwn(field, "value"),
        ) ||
            Object.keys(options.binaryBody).some((key) => !["stream", "contentType", "contentLength"].includes(key)))
    ) {
        throw new TypeError("Invalid native Source client binary metadata");
    }
    const binaryBody = options.binaryBody ? Object.freeze({ ...options.binaryBody }) : undefined;
    return Object.freeze({
        capability,
        binding,
        ...sourceInvocationInput(capability, { input, ...(binaryBody ? { binaryBody } : {}) }),
        ...(binaryBody ? { binaryBody } : {}),
        ...(options.signal ? { signal: options.signal } : {}),
        ...(options.requestContext ? { requestContext: snapshotRequestContext(snapshot(options.requestContext)) } : {}),
        ...(options.idempotencyKey ? { idempotencyKey: options.idempotencyKey } : {}),
        ...(delegation ? { delegation } : {}),
    });
}
export type PreparedSourceClientCall = ReturnType<typeof prepareSourceClientCall>;
