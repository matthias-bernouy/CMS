import type { MongoClient } from "mongodb";
import type { SourceCredentialStore } from "@bernouy/cms-gateway/source/credentials";
import type { LoadedSystemArtifacts } from "../../../../runtime/instances/system/artifacts";

export interface OfficialSourceClusterOptions {
    readonly mongo: MongoClient;
    readonly artifacts: LoadedSystemArtifacts;
    readonly endpoint: string;
    readonly credentials: SourceCredentialStore;
    readonly clock: () => string;
    readonly assertMaintenance: () => Promise<void>;
    readonly completedInstance?: (instanceId: string) => Promise<void>;
}
export interface OfficialSourceClusterPlan {
    readonly format: "ulvia-official-source-cluster-plan/v1";
    readonly digest: string;
    readonly instances: number;
    readonly installations: number;
}
