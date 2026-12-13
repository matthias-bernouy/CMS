import {
    createOfficialSource,
    loadOfficialSourceInventory,
    createSourceHostResource,
    createSourceHostHandler,
} from "@bernouy/ulvia-provider/sources";
import type { SourceHostResource, SourceHostOptions } from "@bernouy/ulvia-provider/sources";
import type { SourceRuntimeReport } from "@bernouy/ulvia-sources/runtime";
import { verifySourceInvocationToken, signSourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import { officialSourceFixture } from "../fixture";
import { contentPorts } from "../../../capabilities/content/mount";

export async function sourceHostFixture() {
    const inventory = await loadOfficialSourceInventory();
    const build = inventory.implementations.find(({ source }) => source.release.sourceId === "ulvia/cms.content")!;
    const native = await officialSourceFixture(build, "source-host-forward-test-key-with-adequate-length", {
        instanceId: "cms:source-host",
        siteId: "default",
    });
    native.options.authorize = async ({ claims }) => claims.actor.kind === "administrator";
    const ports = contentPorts();
    const runtime = await createOfficialSource(native.pin, ports, native.options);
    const hooks = {
        releases: 0,
        opens: 0,
        reports: 0,
        authenticatedReports: 0,
        authenticatedInvocations: 0,
        report: {
            protocol: "ulvia-source-runtime/v1",
            source: native.pin,
            instanceId: native.options.scope.runtimeInstanceId,
            account: { id: native.options.scope.accountId, label: "Owned Content account" },
            build: { version: "1.0.0", digest: `sha256:${"a".repeat(64)}` },
            status: "ready",
        } as SourceRuntimeReport,
    };
    const options = {
        runtime,
        scope: native.options.scope,
        readReport: async () => {
            hooks.reports++;
            return hooks.report;
        },
    };
    const resource = await createSourceHostResource(options);
    const lease = (mounted: SourceHostResource) => {
        hooks.opens++;
        return {
            resource: mounted,
            release: () => {
                hooks.releases++;
            },
        };
    };
    const hostOptions: SourceHostOptions = {
        authenticateReport: async (request) => {
            hooks.authenticatedReports++;
            return request.headers.get("authorization") === "Bearer source-host-report-test-token"
                ? lease(resource)
                : null;
        },
        authenticateInvocation: async (request) => {
            hooks.authenticatedInvocations++;
            try {
                const claims = verifySourceInvocationToken(
                    request.headers.get("authorization")!.slice(7),
                    native.secret,
                    native.options.nowSeconds!(),
                );
                return claims.instanceId === native.options.scope.instanceId &&
                    claims.siteId === native.options.scope.siteId &&
                    claims.runtimeInstanceId === native.options.scope.runtimeInstanceId &&
                    claims.accountId === native.options.scope.accountId &&
                    claims.source.sourceId === native.pin.sourceId &&
                    claims.source.version === native.pin.version &&
                    claims.source.digest === native.pin.digest
                    ? lease(resource)
                    : null;
            } catch {
                return null;
            }
        },
    };
    const handler = createSourceHostHandler(hostOptions);
    return {
        ...native,
        hooks,
        options,
        hostOptions,
        handler,
        resource,
        lease,
        runtime,
        request(path: string, capabilityId: string, input: unknown, foreign = false) {
            const claims = native.claims(capabilityId, {
                actor: { kind: "administrator", subjectId: "owned-content-alias" },
                ...(foreign ? { instanceId: "foreign-cms" } : {}),
            });
            return new Request(`https://source.test${path}`, {
                method: "POST",
                headers: {
                    authorization: `Bearer ${signSourceInvocationToken(native.secret, claims)}`,
                    "x-ulvia-request-id": claims.requestId,
                    "content-type": "application/json",
                },
                body: JSON.stringify(input),
            });
        },
    };
}
