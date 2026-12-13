import { createSourceAdministration, SourceAdministrationError } from "@bernouy/repository/sources/runtime";
import { selectionFixture, grants } from "../selections/fixture";
export async function administrationFixture(protectedSource = false) {
    const f = await selectionFixture();
    const initial = await f.selectionStore.replace(f.scope, f.selections, 0, grants);
    let calls = 0;
    let allowed = true;
    let revokeAt = Infinity;
    const context = { ...f.scope, subject: "administrator" };
    const administration = createSourceAdministration({
        scope: f.scope,
        installations: f.store,
        selections: f.selectionStore,
        protectedSources: protectedSource
            ? [{ sourceId: f.report.source.sourceId, capabilityIds: ["notes.available"] }]
            : [],
        administrator: async (value: typeof context) => {
            calls++;
            if (
                !allowed ||
                calls >= revokeAt ||
                value.instanceId !== f.scope.instanceId ||
                value.siteId !== f.scope.siteId
            ) {
                throw new SourceAdministrationError("FORBIDDEN");
            }
        },
    });
    const selected = initial.state.selections.map(({ sourceId, version, digest, installationId }) => ({
        sourceId,
        version,
        digest,
        installationId,
    }));
    return {
        ...f,
        administration,
        context,
        selected,
        initial,
        calls: () => calls,
        reset() {
            calls = 0;
        },
        revoke() {
            allowed = false;
        },
        revokeOnCall(value: number) {
            revokeAt = value;
        },
    };
}
