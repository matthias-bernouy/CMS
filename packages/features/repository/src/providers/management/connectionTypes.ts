import type { ProviderManifest, ProviderDelegationSelector } from "@bernouy/ulvia-sources/execution";
import type { ProviderConnectionDraftStore } from "./connectionDrafts";
import type { ProviderInstallationLifecycle } from "repository/providers/installations/core/lifecycle/ProviderInstallationLifecycle";
import type { ProviderInstallationPreparation } from "repository/providers/installations/interfaces/ProviderInstallationPreparation";
import type { ProviderRuntimeReport } from "@bernouy/ulvia-sources/execution/installations";

export type ProviderConnectionPreviewInput = {
    providerId: string;
    version: string;
    endpoint: string;
    token: string;
    installationId?: string;
    revision?: number;
};

export type ProviderConnectionPreview = {
    ticket: string;
    operation: "connect" | "reconnect";
    providerId: string;
    providerName: string;
    accountId: string;
    accountLabel: string;
    endpoint: string;
    manifestVersion: string;
    manifestDigest: string;
    contracts: { contractId: string; version: string; status: string }[];
    requests: { contractId: string; capabilityId: string; versionRange: string; optional: boolean }[];
    authorityDigest: string;
    delegation: {
        policies: readonly {
            implementationContractId: string;
            sources: readonly string[];
            allow: readonly ProviderDelegationSelector[];
        }[];
        matches: readonly {
            sourceContractId: string;
            sourceVersion: string;
            sourceDigest: string;
            sourceCapabilityId: string;
            targetContractId: string;
            targetVersion: string;
            targetDigest: string;
            targetCapabilityId: string;
            effect: "query" | "command";
            sensitive: boolean;
            access: "public" | "authenticated" | "admin";
        }[];
    };
    check: string;
};

export type ProviderReportReader = (
    endpoint: string,
    token: string,
    source?: ProviderManifest["source"],
) => Promise<ProviderRuntimeReport>;

export type ProviderConnectionLifecycle = Pick<
    ProviderInstallationLifecycle,
    "prepare" | "prepareModification" | "approve" | "modify" | "observe"
>;

export type PendingProviderConnection = {
    authorityDigest: string;
    preparation: ProviderInstallationPreparation;
    token: string;
    actorId: string;
    createdAt: number;
    previousTokenKey?: string;
};

export type ProviderConnectionDependencies = {
    drafts?: ProviderConnectionDraftStore;
    lifecycle?: ProviderConnectionLifecycle;
    readReport: ProviderReportReader;
    createId?: () => string;
    now?: () => number;
};
