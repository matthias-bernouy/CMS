import { acceptedSourceProvenance, acceptedSourceSignature } from "./acceptedMetadata";
import { sourceInvocationIsCurrent } from "@bernouy/cms-gateway/source/protocol";
import { createHash } from "node:crypto";
import type { SourceGatewayDispatch, SourceGatewayTransport } from "@bernouy/cms-gateway/source";
import { sourceTargetPin } from "@bernouy/cms-gateway/source";
import type { SourceInvocationClaims } from "@bernouy/cms-gateway/source/protocol";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";

export function requiresExecutionWitness(sourceId: string): boolean {
    return sourceId === "ulvia/agents" || sourceId === "ulvia/llm" || sourceId === "ulvia/sandbox";
}

/** Private same-Core acceptance witness. A Source's forward HMAC never proves Core accepted privileged input. */
export class NativeAcceptedInvocations {
    private readonly pending = new Map<
        string,
        { bytes: number; until: number; signature: string; inputDigest: string; consumer?: symbol }
    >();
    private bytes = 0;
    private readonly consumers = new WeakMap<SourceInvocationClaims, symbol>();
    constructor(private readonly now = Date.now) {}
    private input(value: unknown) {
        return createHash("sha256")
            .update("ulvia-native-admin-input/v1\0")
            .update(canonicalizeIJson(value, 16))
            .digest("hex");
    }
    private sweep() {
        for (const [id, entry] of this.pending) {
            if (entry.until <= this.now()) {
                this.pending.delete(id);
                this.bytes -= entry.bytes;
            }
        }
    }
    wrap(transport: SourceGatewayTransport): SourceGatewayTransport {
        const send = transport.sendForGateway.bind(transport);
        return {
            sendForGateway: async (dispatch) => {
                const needed =
                    requiresExecutionWitness(dispatch.route.requested.sourceId) ||
                    (dispatch.route.requested.sourceId === "ulvia/cms.installations" &&
                        dispatch.capabilityId.startsWith("sources.")) ||
                    dispatch.route.requested.sourceId === "ulvia/cms.workflows";
                if (!needed) {
                    return send(dispatch);
                }
                const entry = this.capture(dispatch);
                let opened = false;
                try {
                    return await send({
                        ...dispatch,
                        onDispatch: () => {
                            this.sweep();
                            if (
                                opened ||
                                this.pending.has(dispatch.requestId) ||
                                this.pending.size >= 64 ||
                                this.bytes + entry.bytes > 256 * 1024
                            ) {
                                throw new Error("Native privileged acceptance budget exhausted");
                            }
                            dispatch.onDispatch();
                            this.pending.set(dispatch.requestId, entry);
                            this.bytes += entry.bytes;
                            opened = true;
                        },
                    });
                } finally {
                    const held = this.pending.get(dispatch.requestId);
                    if (opened && held === entry) {
                        this.bytes -= held.bytes;
                        this.pending.delete(dispatch.requestId);
                    }
                }
            },
        };
    }
    assert(claims: SourceInvocationClaims, input: unknown): void {
        this.sweep();
        const entry = this.pending.get(claims.requestId);
        const signature = acceptedSourceSignature({
            instanceId: claims.instanceId,
            siteId: claims.siteId,
            authorityDigest: claims.authorityDigest,
            source: claims.source,
            requested: claims.requested,
            installationId: claims.installationId,
            accountId: claims.accountId,
            runtimeInstanceId: claims.runtimeInstanceId,
            capabilityId: claims.capabilityId,
            actor: claims.actor,
            binding: claims.binding,
            ...acceptedSourceProvenance(claims),
        });
        if (
            !entry ||
            !sourceInvocationIsCurrent(claims, Math.floor(this.now() / 1000)) ||
            entry.signature !== signature ||
            entry.inputDigest !== this.input(input) ||
            (entry.consumer !== undefined && this.consumers.get(claims) !== entry.consumer)
        ) {
            throw new Error("Native privileged invocation was not accepted by this Core");
        }
        if (entry.consumer === undefined) {
            entry.consumer = Symbol();
            this.consumers.set(claims, entry.consumer);
        }
    }
    private capture(dispatch: SourceGatewayDispatch) {
        const target = sourceTargetPin(dispatch.route);
        const capability = dispatch.route.capabilities.find(
            ({ definition }) => definition.id === dispatch.capabilityId,
        )?.definition;
        const binding = capability?.bindings.find(
            (entry) => entry.transport === "http" && (!dispatch.bindingId || entry.id === dispatch.bindingId),
        );
        if (!binding) {
            throw new Error("Native privileged HTTP binding is unavailable");
        }
        const signature = acceptedSourceSignature({
            instanceId: dispatch.instanceId,
            siteId: dispatch.siteId,
            authorityDigest: target.authorityDigest,
            source: target.source,
            requested: target.requested,
            installationId: target.installationId,
            accountId: target.accountId,
            runtimeInstanceId: target.runtimeInstanceId,
            capabilityId: dispatch.capabilityId,
            actor: dispatch.actor,
            binding: { id: binding.id, transport: "http" },
            ...acceptedSourceProvenance(dispatch),
        });
        return {
            signature,
            inputDigest: this.input(dispatch.input),
            bytes: Buffer.byteLength(signature) + 128,
            until: Math.min(this.now() + 30000, dispatch.leaseExpiresAt ?? Infinity),
        };
    }
}
