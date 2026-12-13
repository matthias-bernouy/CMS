import { sourceFixture } from "../../../../packages/platform/sources/tests/fixture";
import { officialSourceIdentity } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/instances/system/execution/sources/identity";
import { expect, test } from "bun:test";
import { eventDefinitionDigest, eventHash } from "@bernouy/cms-events";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { executionFixture } from "../../../../packages/platform/gateway/tests/invocation/sources/execution/fixture";
import { nativeWorkflowContracts } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/recovery/workflows/native/contracts";

test("cached Workflow event declarations never bypass current selection, installation status or report expiry", async () => {
    const f = await executionFixture();
    const event = { id: "notes.changed", sensitive: false, schema: { type: "boolean" as const } };
    await f.add("example/events", { events: [event] });
    await f.review();
    let loads = 0;
    const api = nativeWorkflowContracts(
        { scope: f.scope, routes: f.resolver, invoker: f.gateway() },
        {
            async resolve(sourceId, eventType) {
                loads++;
                const route = (await f.resolver.resolve(f.scope, sourceId))!;
                const owner = {
                    siteId: f.scope.siteId,
                    installationId: route.selection.installationId,
                    namespace: sourceId,
                };
                const digest = eventDefinitionDigest(event);
                return {
                    definitionId: eventHash({ owner, eventType, eventDigest: digest }),
                    contractId: sourceId,
                    installationId: owner.installationId,
                    eventType,
                    version: route.requested.version,
                    digest,
                    schemaJson: JSON.stringify(event.schema, null, 2),
                    sensitive: false,
                    retired: false,
                    createdAt: "2026-12-12T00:00:00.000Z",
                };
            },
        },
        "ulvia/primary-provider",
        [],
        "https://notes.example.com",
    );
    expect(await api.resolveEvent!("example/events", event.id)).toMatchObject({ eventType: event.id });
    await api.resolveEvent!("example/events", event.id);
    expect(loads).toBe(1);
    await f.review();
    await api.resolveEvent!("example/events", event.id);
    expect(loads).toBe(2);
    f.replaceRow("example/events", (row) => ({
        ...row,
        revision: row.revision + 1,
        installation: { ...row.installation, status: "disabled" },
    }));
    await expect(api.resolveEvent!("example/events", event.id)).rejects.toThrow();
    expect(loads).toBe(2);
    f.replaceRow("example/events", (row) => ({
        ...row,
        revision: row.revision + 1,
        installation: { ...row.installation, status: "enabled" },
    }));
    expect(canonicalizeIJson((await api.resolveEvent!("example/events", event.id)).schema)).toBe(
        canonicalizeIJson(event.schema),
    );
    expect(loads).toBe(2);
    f.setClock("2026-12-12T00:01:01Z");
    await expect(api.resolveEvent!("example/events", event.id)).rejects.toThrow();
    expect(loads).toBe(2);
});

test("remote operation sources cannot borrow the colocated Source queue even with matching code and stable account identity", async () => {
    const f = await executionFixture();
    const base = await sourceFixture("example/operations");
    const source = await f.add("example/operations", {
        capabilities: base.capabilities.map((capability) => ({
            ...capability,
            behavior: { effect: "command", execution: "operation", sensitive: true, idempotency: "keyed" },
            bindings: capability.bindings.map((binding) => ({
                ...binding,
                method: "POST",
                response: { ...binding.response, successStatuses: [202] },
            })),
        })),
        connection: {
            ...base.connection,
            endpoint: { allowedOrigins: ["https://notes.example.com", "https://remote.example.com"] },
        },
    });
    const configure = async (endpoint: string) => {
        f.replaceRow(source.release.sourceId, (row) => {
            const installation = {
                ...row.installation,
                endpoint,
                accountId: f.scope.instanceId,
                runtimeInstanceId: officialSourceIdentity({
                    ...f.scope,
                    sourceId: source.release.sourceId,
                    installationId: row.installation.id,
                }).runtimeInstanceId,
            };
            return {
                ...row,
                revision: row.revision + 1,
                installation,
                observation: {
                    ...row.observation!,
                    report: {
                        ...row.observation!.report,
                        instanceId: installation.runtimeInstanceId,
                        account: { id: installation.accountId, label: "Owned account" },
                    },
                },
            };
        });
        await f.review();
    };
    await configure("https://notes.example.com");
    const api = nativeWorkflowContracts(
        { scope: f.scope, routes: f.resolver, invoker: f.gateway() },
        {
            resolve: async () => {
                throw new Error("Operation metadata must not call Events");
            },
        },
        "ulvia/primary-provider",
        [{ sourceId: source.release.sourceId, version: source.release.version, digest: source.digest }],
        "https://notes.example.com",
    );
    expect(await api.resolve(source.release.sourceId, "notes.available")).toMatchObject({ operationReadable: true });
    await configure("https://remote.example.com");
    expect(await api.resolve(source.release.sourceId, "notes.available")).toMatchObject({ operationReadable: false });
});
