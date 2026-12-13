import { createHash } from "node:crypto";
import {
    SourceCredentialAuthenticator,
    sourceCredentialKeyId,
    sourceCredentialFingerprint,
} from "@bernouy/cms-gateway/source/credentials";
import type {
    SourceCredentialState,
    SourceCredentialMaterial,
    SourceCredentialAuthenticationOptions,
} from "@bernouy/cms-gateway/source/credentials";
import { signSourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import type { SourceInvocationClaims } from "@bernouy/cms-gateway/source/protocol";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { nativeStateFixture } from "../../../../../sources/tests/native/fixture";

export const FORWARD_KEY = "native-source-authentication-forward-fixture-key";
export const RETURN_KEY = "native-source-authentication-return-fixture-key";
export const hash = (value: unknown) => `sha256:${createHash("sha256").update(canonicalizeIJson(value)).digest("hex")}`;

export async function authenticationFixture() {
    const native = await nativeStateFixture();
    let row = { installation: native.installation, revision: 1, authorityDigest: hash(native.installation) };
    const reference = {
        instanceId: native.installation.instanceId,
        siteId: native.installation.siteId,
        sourceId: native.source.release.sourceId,
        installationId: native.installation.id,
    };
    let now = Date.parse("2026-12-12T00:00:01Z") / 1000;
    const make = (direction: "forward" | "return", secret: string): SourceCredentialMaterial => ({
        format: "ulvia-source-credential/v1",
        identity: {
            ...reference,
            direction,
            credentialRef:
                direction === "forward" ? native.installation.credentialRef : native.installation.gatewayCredentialRef!,
        },
        status: "active",
        revision: 1,
        keyId: sourceCredentialKeyId(direction, secret),
        fingerprint: sourceCredentialFingerprint(secret),
        createdAt: "2026-12-12T00:00:00Z",
        updatedAt: "2026-12-12T00:00:00Z",
        secret,
    });
    const forward = make("forward", FORWARD_KEY),
        returning = make("return", RETURN_KEY);
    const states = new Map<string, SourceCredentialState>(
        [forward, returning].map(({ secret: _secret, ...state }) => [state.identity.direction, state]),
    );
    const calls = { key: 0, state: 0, installation: 0, metadata: 0, active: 0 };
    const hooks: {
        active: boolean;
        beforeInstallation?: () => Promise<void>;
        beforeState?: () => Promise<void>;
        beforeMetadata?: () => Promise<void>;
    } = { active: true };
    const options: SourceCredentialAuthenticationOptions = {
        credentials: {
            findByKeyId: async (direction, keyId) => {
                calls.key++;
                const value = direction === "forward" ? forward : returning;
                return keyId === value.keyId && states.get(direction)?.status === "active" ? value : null;
            },
            activeStateByKeyId: async (direction, keyId) => {
                calls.key++;
                const value = states.get(direction);
                return value?.status === "active" && value.keyId === keyId ? { ...value, status: "active" } : null;
            },
            state: async (identity) => {
                calls.state++;
                await hooks.beforeState?.();
                return states.get(identity.direction) ?? null;
            },
        },
        installations: {
            get: async () => {
                calls.installation++;
                await hooks.beforeInstallation?.();
                return row;
            },
            authorityState: async (references) => {
                calls.metadata++;
                await hooks.beforeMetadata?.();
                return references.map((reference) => ({
                    reference,
                    revision: row.revision,
                    authorityDigest: row.authorityDigest,
                }));
            },
        },
        active: async () => {
            calls.active++;
            return hooks.active;
        },
        nowSeconds: () => now,
    };
    return {
        ...native,
        reference,
        forward,
        returning,
        states,
        options,
        calls,
        hooks,
        authenticator: new SourceCredentialAuthenticator(options),
        change(update: (value: typeof row) => typeof row) {
            row = update(row);
            row.authorityDigest = hash(row.installation);
        },
        row: () => row,
        advance: (seconds: number) => {
            now += seconds;
        },
        claims(patch: Partial<SourceInvocationClaims> = {}): SourceInvocationClaims {
            return {
                protocol: "ulvia-source-invocation/v1",
                instanceId: reference.instanceId,
                siteId: reference.siteId,
                installationId: reference.installationId,
                source: native.installation.approval.source,
                requested: native.installation.approval.source,
                requestId: crypto.randomUUID(),
                runtimeInstanceId: native.installation.runtimeInstanceId,
                accountId: native.installation.accountId,
                authorityDigest: row.authorityDigest,
                actor: { kind: "anonymous" },
                capabilityId: "notes.available",
                binding: { id: "http", transport: "http" },
                issuedAt: now,
                expiresAt: now + 30,
                ...patch,
            };
        },
        token(claims: SourceInvocationClaims) {
            return signSourceInvocationToken(FORWARD_KEY, claims);
        },
    };
}
