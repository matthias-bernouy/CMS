import type { Db } from "mongodb";
import type { SourceCredentialStore } from "@bernouy/cms-gateway/source/credentials";
import type { LoadedSystemArtifacts } from "../../../../../runtime/instances/system/artifacts";
import type { OfficialSourceStateProposal, OfficialSourceStateSnapshot } from "../../interfaces";

export interface OfficialSourceStateApplication {
    readonly db: Db;
    readonly artifacts: LoadedSystemArtifacts;
    readonly endpoint: string;
    readonly proposal: OfficialSourceStateProposal;
    readonly credentials: SourceCredentialStore;
    readonly clock: () => string;
    /** Must verify the operator-owned stopped-writers/closed-ingress checkpoint lease. */
    readonly assertMaintenance: () => Promise<void>;
    readonly readSnapshot: () => Promise<OfficialSourceStateSnapshot>;
    /** Operator progress only; contains no key material. Throwing leaves the immutable intent resumable. */
    readonly progress?: (
        step: "credentials" | "installation" | "selections" | "account-bindings" | "event-targets",
        sourceId?: string,
    ) => Promise<void>;
}
