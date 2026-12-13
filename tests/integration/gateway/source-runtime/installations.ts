import type { Db } from "mongodb";
import type { createNativeSourceGateway } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/gateway/native/sources";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import type { SourceRuntimeReport } from "@bernouy/ulvia-sources/runtime";
import { MongoSourceInstallationMigration } from "@bernouy/repository/sources/runtime/migration/mongo";
import { runtimeScope, runtimeClock } from "./definitions";

/** Test operator setup, separate from the SDK host's code-owned technical reports. */
export async function prepareRuntimeInstallation(
    gateway: Awaited<ReturnType<typeof createNativeSourceGateway>>,
    source: AdmittedSourceRelease,
    report: SourceRuntimeReport,
    options: {
        db: Db;
        origin: string;
        installationId: string;
        credentialRef: string;
        gatewayCredentialRef: string;
        unobserved: boolean;
    },
) {
    const fields = {
        ...runtimeScope,
        id: options.installationId,
        authorityId: "ulvia/primary-provider",
        runtimeInstanceId: report.instanceId,
        accountId: report.account.id,
        endpoint: options.origin,
        credentialRef: options.credentialRef,
        gatewayCredentialRef: options.gatewayCredentialRef,
        configuration: {},
    };
    if (options.unobserved) {
        const adoption = new MongoSourceInstallationMigration(options.db, runtimeScope, runtimeClock);
        await adoption.init();
        return adoption.adopt(
            {
                ...fields,
                format: "ulvia-source-installation/v1",
                status: "enabled",
                approval: {
                    source: report.source,
                    approvedAt: runtimeClock(),
                    approvedBy: "operator:source-migration",
                },
                createdAt: runtimeClock(),
                updatedAt: runtimeClock(),
            },
            source,
        );
    }
    return gateway.installations.approve({
        candidate: { ...fields, source: report.source },
        report,
        preparedAt: runtimeClock(),
        approvedBy: "administrator",
    });
}
