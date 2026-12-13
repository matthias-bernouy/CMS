import type {
    SourceInstallationAuthorityReader,
    SourceInstallationReference,
    StoredSourceInstallation,
} from "@bernouy/ulvia-sources/runtime";
import type { SourceInvocationClaims, SourceInvocationActor } from "cms-gateway/protocol/source/interfaces";
import type { SourceCredentialStore, SourceCredentialState } from "./credentials";

export interface SourceCredentialAuthenticationOptions {
    readonly credentials: Pick<SourceCredentialStore, "findByKeyId" | "activeStateByKeyId" | "state">;
    /** A host may resolve realms internally; caller claims never select a tenant before credential proof. */
    readonly installations: SourceInstallationAuthorityReader;
    active(reference: SourceInstallationReference): Promise<boolean>;
    readonly nowSeconds?: () => number;
}
export interface SourceAuthenticatedInvocation {
    readonly claims: SourceInvocationClaims;
    readonly credential: SourceCredentialState;
    readonly installation: StoredSourceInstallation;
}
export interface SourceAuthenticatedReturn {
    readonly actor: Extract<SourceInvocationActor, { kind: "source" }>;
    readonly credential: SourceCredentialState;
    readonly installation: StoredSourceInstallation;
}
