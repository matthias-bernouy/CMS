import { timingSafeEqual } from "node:crypto";
import { readSourceInvocationKeyId, verifySourceInvocationToken } from "cms-gateway/protocol/source/token";
import { sourceInvocationIsCurrent } from "cms-gateway/protocol/source/claims";
import { canonicalizeIJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import type {
    SourceCredentialAuthenticationOptions,
    SourceAuthenticatedInvocation,
    SourceAuthenticatedReturn,
} from "../../interfaces/credential-authentication";
import { sourceCredentialKeyId, sourceCredentialFingerprint, credentialSecret } from "../credentials";
import { authenticationOptions, authenticationMaterial, authenticationState } from "./capture";
import { currentCredentialInstallation } from "./current";

/** Prove possession and exact current scope; capability, browser and machine grants remain separate. */
export class SourceCredentialAuthenticator {
    readonly #options;
    constructor(options: SourceCredentialAuthenticationOptions) {
        this.#options = authenticationOptions(options);
    }

    async authenticateInvocation(token: string): Promise<SourceAuthenticatedInvocation | null> {
        let keyId: string;
        try {
            keyId = readSourceInvocationKeyId(token);
        } catch {
            return null;
        }
        const found = await this.#options.credentials.findByKeyId("forward", keyId);
        if (!found) {
            return null;
        }
        const material = authenticationMaterial(found);
        if (material.identity.direction !== "forward" || material.keyId !== keyId) {
            throw new TypeError("Source credential selector escaped its forward scope");
        }
        let claims;
        try {
            claims = verifySourceInvocationToken(token, material.secret, this.#options.nowSeconds!());
        } catch {
            return null;
        }
        const identity = material.identity;
        if (
            claims.instanceId !== identity.instanceId ||
            claims.siteId !== identity.siteId ||
            claims.source.sourceId !== identity.sourceId ||
            claims.installationId !== identity.installationId
        ) {
            return null;
        }
        const { secret: _secret, ...state } = material;
        const current = await currentCredentialInstallation(this.#options, state);
        if (
            !current ||
            current.authorityDigest !== claims.authorityDigest ||
            current.installation.runtimeInstanceId !== claims.runtimeInstanceId ||
            current.installation.accountId !== claims.accountId ||
            canonicalizeIJson(current.installation.approval.source) !== canonicalizeIJson(claims.source) ||
            !sourceInvocationIsCurrent(claims, this.#options.nowSeconds!())
        ) {
            return null;
        }
        return deepFreeze({ claims, credential: state, installation: current });
    }

    async authenticateReturn(token: string): Promise<SourceAuthenticatedReturn | null> {
        let fingerprint: string;
        try {
            fingerprint = sourceCredentialFingerprint(token);
        } catch {
            return null;
        }
        const value = await this.#options.credentials.activeStateByKeyId("return", fingerprint);
        if (!value) {
            return null;
        }
        const state = authenticationState(value);
        if (state.identity.direction !== "return" || state.keyId !== fingerprint || state.fingerprint !== fingerprint) {
            throw new TypeError("Source return selector escaped its credential scope");
        }
        const current = await currentCredentialInstallation(this.#options, state);
        if (!current) {
            return null;
        }
        return deepFreeze({
            credential: state,
            installation: current,
            actor: {
                kind: "source" as const,
                source: current.installation.approval.source,
                installationId: current.installation.id,
                credentialFingerprint: fingerprint,
            },
        });
    }

    /** Technical report proof may precede approval. It never authenticates business invocation or a browser actor. */
    async authenticateReport(token: string) {
        let keyId: string;
        try {
            keyId = sourceCredentialKeyId("forward", credentialSecret(token));
        } catch {
            return null;
        }
        const value = await this.#options.credentials.findByKeyId("forward", keyId);
        if (!value) {
            return null;
        }
        const material = authenticationMaterial(value);
        if (material.identity.direction !== "forward" || material.keyId !== keyId) {
            throw new TypeError("Source report selector escaped its credential scope");
        }
        const input = Buffer.from(token);
        const expected = Buffer.from(material.secret);
        if (input.length !== expected.length || !timingSafeEqual(input, expected)) {
            return null;
        }
        const { secret: _secret, ...state } = material;
        const current = await this.#options.credentials.state(state.identity);
        return current && canonicalizeIJson(authenticationState(current)) === canonicalizeIJson(state)
            ? deepFreeze(state)
            : null;
    }
}
