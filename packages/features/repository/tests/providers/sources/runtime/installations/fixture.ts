import { InMemorySourceInstallationStore } from "@bernouy/repository/sources/runtime";
import type { SourceApprovalCommand } from "@bernouy/repository/sources/runtime";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import type { SourceSelectionCatalogue } from "@bernouy/ulvia-sources/runtime";
import { InMemorySourceInstallationRecords } from "repository/repository/sources/runtime/default-implementation/memory/records";
import { nativeStateFixture } from "../../../../../../../platform/sources/tests/native/fixture";

export async function installationFixture(sourceId = "example/notes") {
    const native = await nativeStateFixture(sourceId);
    const { format, status, approval, createdAt, updatedAt, ...fields } = native.installation;
    const scope = { instanceId: fields.instanceId, siteId: fields.siteId };
    const reference = { ...scope, sourceId, installationId: fields.id };
    const command: SourceApprovalCommand = {
        candidate: { ...fields, source: approval.source },
        report: native.report,
        preparedAt: approval.approvedAt,
        approvedBy: approval.approvedBy,
    };
    const sources = new Map<string, AdmittedSourceRelease>([[sourceId, native.source]]);
    const reads: string[] = [];
    let available = true;
    let now = approval.approvedAt;
    const catalogue: SourceSelectionCatalogue = {
        get: async (id, version) => {
            reads.push(id);
            const source = sources.get(id);
            return source?.release.version === version ? source : null;
        },
        isSelectable: async () => available,
    };
    const clock = () => now;
    const records = new InMemorySourceInstallationRecords();
    const store = new InMemorySourceInstallationStore(scope, catalogue, clock, records);
    return {
        ...native,
        command,
        scope,
        reference,
        sources,
        reads,
        catalogue,
        clock,
        records,
        store,
        setClock(value: string) {
            now = value;
        },
        setAvailable(value: boolean) {
            available = value;
        },
    };
}
