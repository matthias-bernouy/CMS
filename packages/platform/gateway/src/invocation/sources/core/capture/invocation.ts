import { isResourceId } from "@bernouy/resource-identity";
import { isTraceContext } from "@bernouy/logging";
import {
    canonicalIJsonBytes,
    parseStrictJson,
    deepFreeze,
    MAX_CAPABILITY_JSON_BYTES,
} from "@bernouy/ulvia-sources/language/protocol";
import { assertSourceScope } from "@bernouy/ulvia-sources/runtime";
import { snapshotRequestContext } from "cms-gateway/protocol/http/requestContext";
import { decodeActorCredential, encodeActorCredential } from "cms-gateway/protocol/TrustedCapabilityEffects";
import { fields, identifier, text } from "cms-gateway/protocol/source/fields";
import type { SourceGatewayInvocation } from "../interfaces/invocation";
import { SourceGatewayError } from "../../errors";
import { gatewayActor, binaryBody, expectedTarget } from "./actor";

const required = ["instanceId", "siteId", "sourceId", "capabilityId", "input", "actor"];
const optional = [
    "bindingId",
    "bindingTransport",
    "binaryBody",
    "idempotencyKey",
    "actorCredential",
    "metadataOnly",
    "signal",
    "requestContext",
    "trace",
    "eventCausation",
    "expectedTarget",
    "delegationTicket",
];
/** No caller-owned JSON or getter survives the first asynchronous authority lookup. */
export function captureSourceInvocation(value: SourceGatewayInvocation): SourceGatewayInvocation {
    try {
        fields(value, required, optional);
        if (Object.values(Object.getOwnPropertyDescriptors(value)).some((field) => !("value" in field))) {
            throw new TypeError("Accessor invocation fields are forbidden");
        }
        const { signal, binaryBody: body, ...data } = value;
        if (signal !== undefined && !(signal instanceof AbortSignal)) {
            throw new TypeError("Invalid Source cancellation signal");
        }
        const input = Object.fromEntries(Object.entries(data).filter(([, field]) => field !== undefined));
        const row = fields(
            parseStrictJson(canonicalIJsonBytes(input, 64), MAX_CAPABILITY_JSON_BYTES, 64),
            required,
            optional,
        );
        const instanceId = identifier(row.instanceId);
        const siteId = identifier(row.siteId);
        assertSourceScope({ instanceId, siteId }, { instanceId, siteId });
        if (!isResourceId(row.sourceId)) {
            throw new TypeError("Invalid Source identifier");
        }
        if (row.trace !== undefined && !isTraceContext(row.trace)) {
            throw new TypeError("Invalid Source trace");
        }
        if (row.metadataOnly !== undefined && typeof row.metadataOnly !== "boolean") {
            throw new TypeError("Invalid Source representation");
        }
        if (
            row.eventCausation !== undefined &&
            (!Array.isArray(row.eventCausation) ||
                row.eventCausation.length > 32 ||
                row.eventCausation.some((hash) => typeof hash !== "string" || !/^[a-f0-9]{64}$/u.test(hash)))
        ) {
            throw new TypeError("Invalid Source event ancestry");
        }
        const actor = gatewayActor(row.actor);
        if (row.delegationTicket !== undefined && actor.kind !== "source") {
            throw new TypeError("Delegation requires an authenticated Source");
        }
        return Object.freeze({
            instanceId,
            siteId,
            sourceId: row.sourceId as string,
            capabilityId: text(row.capabilityId, /^(?=.{1,128}$)[a-z][a-z0-9]*(?:[.-][a-z][a-z0-9]*)*$/u),
            input: deepFreeze(row.input),
            actor,
            ...(row.bindingId === undefined ? {} : { bindingId: text(row.bindingId, /^[a-z][a-z0-9.-]{0,63}$/u) }),
            ...(row.bindingTransport === undefined
                ? {}
                : { bindingTransport: text(row.bindingTransport, /^[a-z]{1,32}$/u) }),
            ...(row.idempotencyKey === undefined ? {} : { idempotencyKey: identifier(row.idempotencyKey) }),
            ...(row.actorCredential === undefined
                ? {}
                : {
                      actorCredential: Object.freeze(
                          decodeActorCredential(
                              encodeActorCredential(
                                  row.actorCredential as SourceGatewayInvocation["actorCredential"] & {},
                              ),
                          )!,
                      ),
                  }),
            ...(row.metadataOnly === undefined ? {} : { metadataOnly: row.metadataOnly as boolean }),
            ...(row.trace === undefined
                ? {}
                : { trace: deepFreeze(row.trace as NonNullable<SourceGatewayInvocation["trace"]>) }),
            ...(row.eventCausation === undefined
                ? {}
                : { eventCausation: deepFreeze(row.eventCausation as readonly string[]) }),
            ...(row.delegationTicket === undefined
                ? {}
                : { delegationTicket: text(row.delegationTicket, /^[A-Za-z0-9_-]{43}$/u) }),
            ...(row.expectedTarget === undefined ? {} : { expectedTarget: expectedTarget(row.expectedTarget) }),
            ...(row.requestContext === undefined ? {} : { requestContext: snapshotRequestContext(row.requestContext) }),
            ...(body === undefined ? {} : { binaryBody: binaryBody(body) }),
            ...(signal ? { signal } : {}),
        });
    } catch (cause) {
        throw new SourceGatewayError("invalid_input", "Invalid native Source invocation", { cause });
    }
}
