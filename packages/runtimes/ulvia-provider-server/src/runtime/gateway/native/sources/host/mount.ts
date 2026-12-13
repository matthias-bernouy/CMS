import { requiresExecutionWitness } from "../authority/accepted";
import { createSourceHostResource } from "@bernouy/ulvia-provider/sources";
import { parseSourceRuntimeReport } from "@bernouy/ulvia-sources/runtime";
import type { SourceInstallationCandidate } from "@bernouy/repository/sources/runtime";
import type { NativeInstanceSourceHostOptions } from "./interfaces";

export async function mountInstanceSource(
    options: NativeInstanceSourceHostOptions,
    installed: Pick<SourceInstallationCandidate, "source" | "authorityId" | "accountId" | "runtimeInstanceId">,
) {
    const { gateway, mount, services, execution, clock } = options;
    const scope = {
        ...options.scope,
        authorityId: installed.authorityId,
        accountId: installed.accountId,
        runtimeInstanceId: installed.runtimeInstanceId,
    };
    const runtime = await mount(installed.source, services, {
        ...execution,
        scope,
        ...(execution.logger ? { logger: execution.logger.child({ sourceId: installed.source.sourceId }) } : {}),
        installations: gateway.installations,
        nowSeconds: () => Math.floor(Date.parse(clock()) / 1000),
        authenticate: async (request) =>
            (await gateway.authentication.authenticateInvocation(request.headers.get("authorization")?.slice(7) ?? ""))
                ?.claims ?? null,
        ...gateway.receiverAuthority,
        ...(requiresExecutionWitness(installed.source.sourceId)
            ? {
                  assertAcceptedInput: (claims, input) => gateway.acceptedInvocations.assert(claims, input),
              }
            : {}),
    });
    const report = parseSourceRuntimeReport({
        protocol: "ulvia-source-runtime/v1",
        source: installed.source,
        instanceId: installed.runtimeInstanceId,
        account: { id: installed.accountId, label: options.label },
        build: options.build,
        status: "ready",
    });
    const resource = createSourceHostResource({ runtime, scope, readReport: async () => report });
    return { resource, report };
}
