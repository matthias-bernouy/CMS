import { createHash } from "node:crypto";
import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import {
    parseSourceInstallation,
    parseSourceInstallationReference,
    parseSourceRuntimeReport,
} from "@bernouy/ulvia-sources/runtime";
import type { StoredSourceInstallation } from "@bernouy/ulvia-sources/runtime";
import type { SourceCredentialState, SourceCredentialMaterial } from "../../interfaces/credentials";
import type { SourceCredentialAuthenticationOptions } from "../../interfaces/credential-authentication";
import { fields, snapshot, digest } from "cms-gateway/protocol/source/fields";
import {
    sourceCredentialIdentity,
    credentialSelector,
    credentialTime,
    SOURCE_CREDENTIAL_FORMAT,
    credentialSecret,
    sourceCredentialKeyId,
    sourceCredentialFingerprint,
} from "../credentials";

export function authenticationOptions(
    value: SourceCredentialAuthenticationOptions,
): SourceCredentialAuthenticationOptions {
    if (
        [
            value.credentials?.findByKeyId,
            value.credentials?.activeStateByKeyId,
            value.credentials?.state,
            value.installations?.get,
            value.installations?.authorityState,
            value.active,
        ].some((port) => typeof port !== "function") ||
        (value.nowSeconds !== undefined && typeof value.nowSeconds !== "function")
    ) {
        throw new TypeError(
            "Source credential authentication requires current keys, installations and realm authority",
        );
    }
    return Object.freeze({
        credentials: Object.freeze({
            findByKeyId: value.credentials.findByKeyId.bind(value.credentials),
            activeStateByKeyId: value.credentials.activeStateByKeyId.bind(value.credentials),
            state: value.credentials.state.bind(value.credentials),
        }),
        installations: Object.freeze({
            get: value.installations.get.bind(value.installations),
            authorityState: value.installations.authorityState.bind(value.installations),
        }),
        active: value.active.bind(value),
        nowSeconds: value.nowSeconds?.bind(value) ?? (() => Math.floor(Date.now() / 1000)),
    });
}
export function authenticationState(value: unknown): SourceCredentialState {
    const row = fields(snapshot(value), [
        "format",
        "identity",
        "revision",
        "status",
        "keyId",
        "fingerprint",
        "createdAt",
        "updatedAt",
    ]);
    const identity = sourceCredentialIdentity(row.identity);
    if (
        row.format !== SOURCE_CREDENTIAL_FORMAT ||
        !Number.isSafeInteger(row.revision) ||
        (row.revision as number) < 1 ||
        (row.status !== "active" && row.status !== "revoked") ||
        Date.parse(credentialTime(row.updatedAt)) < Date.parse(credentialTime(row.createdAt))
    ) {
        throw new TypeError("Malformed Source credential authentication state");
    }
    const keyId = credentialSelector(identity.direction, row.keyId as string).keyId;
    const fingerprint = digest(row.fingerprint);
    if (identity.direction === "return" && keyId !== fingerprint) {
        throw new TypeError("Invalid Source return fingerprint");
    }
    return deepFreeze({
        format: SOURCE_CREDENTIAL_FORMAT,
        identity,
        revision: row.revision as number,
        status: row.status,
        keyId,
        fingerprint,
        createdAt: row.createdAt as string,
        updatedAt: row.updatedAt as string,
    });
}
export function authenticationMaterial(value: unknown): SourceCredentialMaterial {
    const row = fields(snapshot(value), [
        "format",
        "identity",
        "revision",
        "status",
        "keyId",
        "fingerprint",
        "createdAt",
        "updatedAt",
        "secret",
    ]);
    const { secret, ...metadata } = row;
    const state = authenticationState(metadata);
    const material = credentialSecret(secret);
    if (
        state.status !== "active" ||
        sourceCredentialKeyId(state.identity.direction, material) !== state.keyId ||
        sourceCredentialFingerprint(material) !== state.fingerprint
    ) {
        throw new TypeError("Source key material disagrees with its authenticated metadata");
    }
    return deepFreeze({ ...state, status: "active", secret: material });
}
export function authenticationInstallation(value: unknown): StoredSourceInstallation {
    const row = fields(
        parseStrictJson(canonicalizeIJson(value, 34), 1024 * 1024, 34),
        ["installation", "revision", "authorityDigest"],
        ["observation"],
    );
    const installation = parseSourceInstallation(row.installation);
    const authorityDigest = digest(row.authorityDigest);
    if (
        !Number.isSafeInteger(row.revision) ||
        (row.revision as number) < 1 ||
        authorityDigest !== `sha256:${createHash("sha256").update(canonicalizeIJson(installation)).digest("hex")}`
    ) {
        throw new TypeError("Malformed Source authentication installation state");
    }
    const observation = row.observation === undefined ? undefined : fields(row.observation, ["observedAt", "report"]);
    if (
        observation &&
        (typeof observation.observedAt !== "string" || !Number.isFinite(Date.parse(observation.observedAt)))
    ) {
        throw new TypeError("Invalid Source observation time");
    }
    return deepFreeze({
        installation,
        revision: row.revision as number,
        authorityDigest,
        ...(observation
            ? {
                  observation: {
                      observedAt: observation.observedAt as string,
                      report: parseSourceRuntimeReport(observation.report),
                  },
              }
            : {}),
    });
}
export function credentialReference(state: SourceCredentialState) {
    const { direction: _direction, credentialRef: _credential, ...reference } = state.identity;
    return parseSourceInstallationReference(reference);
}
