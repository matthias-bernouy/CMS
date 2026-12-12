import { admitSourceRelease } from "@bernouy/ulvia-sources";
import type { SourceInstallation, SourceRuntimeReport } from "@bernouy/ulvia-sources/runtime";
import { sourceFixture, emptyReader } from "../fixture";

export async function nativeStateFixture(sourceId = "example/notes") {
    const source = await admitSourceRelease(await sourceFixture(sourceId), emptyReader);
    const pin = { sourceId: source.release.sourceId, version: source.release.version, digest: source.digest };
    const installation: SourceInstallation = {
        format: "ulvia-source-installation/v1",
        id: "retained-installation",
        instanceId: "cms:instance",
        siteId: "default",
        authorityId: "ulvia/primary-provider",
        accountId: "account:one",
        runtimeInstanceId: "runtime:instance",
        endpoint: "https://notes.example.com",
        status: "enabled",
        approval: { source: pin, approvedAt: "2026-12-12T00:00:00Z", approvedBy: "administrator" },
        credentialRef: "${SOURCE_FORWARD_TOKEN}",
        gatewayCredentialRef: "${SOURCE_REVERSE_TOKEN}",
        configuration: {},
        createdAt: "2026-12-12T00:00:00Z",
        updatedAt: "2026-12-12T00:00:00Z",
    };
    const report: SourceRuntimeReport = {
        protocol: "ulvia-source-runtime/v1",
        source: pin,
        instanceId: installation.runtimeInstanceId,
        account: { id: installation.accountId, label: "Owned runtime account" },
        build: { version: "1.2.0", digest: `sha256:${"a".repeat(64)}` },
        status: "ready",
    };
    return { source, installation, report };
}
