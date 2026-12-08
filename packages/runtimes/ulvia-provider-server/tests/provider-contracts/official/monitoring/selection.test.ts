import { expect, test } from "bun:test";
import { createProtectedProviderManagement } from "../../../../src/runtime/gateway/protectedManagement";

const control = {
    contractId: "ulvia/cms.installations",
    version: "1.0.0",
    digest: `sha256:${"a".repeat(64)}`,
};
const content = {
    contractId: "ulvia/cms.content",
    version: "1.0.0",
    digest: `sha256:${"b".repeat(64)}`,
};
const systemInstallation = {
    id: "provider:system",
    providerId: "ulvia/primary-provider",
    accountId: "instance:control",
};

test("native monitoring cannot be removed, redirected or repinned before any selection mutation", async () => {
    let writes = 0;
    const monitoring = { ...content, contractId: "ulvia/cms.monitoring" };
    const management = createProtectedProviderManagement(
        {
            list: async () => ({ installations: [systemInstallation] }),
            replaceSelections: async () => {
                writes++;
                return { revision: 2, selected: [] };
            },
        } as never,
        { id: systemInstallation.accountId } as never,
        { manifest: { providerId: systemInstallation.providerId }, contracts: [control, monitoring] } as never,
    );
    const baseline = [
        { ...control, installationId: systemInstallation.id },
        { ...content, contractId: "ulvia/cms.observability", installationId: systemInstallation.id },
    ];
    for (const extra of [
        [],
        [{ ...monitoring, installationId: "foreign" }],
        [{ ...monitoring, installationId: systemInstallation.id, version: "9.0.0" }],
        [{ ...monitoring, installationId: systemInstallation.id, digest: "sha256:" + "c".repeat(64) }],
    ]) {
        await expect(
            management.replaceSelections({ expectedRevision: 1, selections: [...baseline, ...extra] }),
        ).rejects.toMatchObject({ code: "monitoring_selection_protected" });
    }
    expect(writes).toBe(0);
    await management.replaceSelections({
        expectedRevision: 1,
        selections: [...baseline, { ...monitoring, installationId: systemInstallation.id }],
    });
    expect(writes).toBe(1);
});
