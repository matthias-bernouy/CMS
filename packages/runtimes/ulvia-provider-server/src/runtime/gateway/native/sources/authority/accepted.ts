import { sourceInvocationIsCurrent } from "@bernouy/cms-gateway/source/protocol";
import { createHash } from "node:crypto";
import type { SourceGatewayDispatch, SourceGatewayTransport } from "@bernouy/cms-gateway/source";
import { sourceTargetPin } from "@bernouy/cms-gateway/source";
import type { SourceInvocationClaims } from "@bernouy/cms-gateway/source/protocol";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";

/** Private same-Core acceptance witness. A Source's forward HMAC never proves Core accepted an administrator's input. */
export class NativeAcceptedInvocations {
    private readonly pending = new Map<
        string,
        { bytes: number; until: number; signature: string; inputDigest: string }
    >();
    private bytes = 0;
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
                    dispatch.route.requested.sourceId === "ulvia/cms.installations" &&
                    dispatch.capabilityId.startsWith("sources.");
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
                                throw new Error("Native administrator acceptance budget exhausted");
                            }
                            dispatch.onDispatch();
                            this.pending.set(dispatch.requestId, entry);
                            this.bytes += entry.bytes;
                            opened = true;
                        },
                    });
                } finally {
                    const held = this.pending.get(dispatch.requestId);
                    if (opened && held) {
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
        const signature = canonicalizeIJson({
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
        });
        if (
            !entry ||
            !sourceInvocationIsCurrent(claims, Math.floor(this.now() / 1000)) ||
            entry.signature !== signature ||
            entry.inputDigest !== this.input(input)
        ) {
            throw new Error("Native administrator invocation was not accepted by this Core");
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
            throw new Error("Native administrator HTTP binding is unavailable");
        }
        const signature = canonicalizeIJson({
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
        });
        return {
            signature,
            inputDigest: this.input(dispatch.input),
            bytes: Buffer.byteLength(signature) + 128,
            until: Math.min(this.now() + 30000, dispatch.leaseExpiresAt ?? Infinity),
        };
    }
}
