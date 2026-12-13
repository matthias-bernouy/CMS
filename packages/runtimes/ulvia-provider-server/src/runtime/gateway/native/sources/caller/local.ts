import { parseSourceReference } from "@bernouy/ulvia-sources/runtime";
import type { SourceMachineCallerOptions } from "./interfaces";
import type { SourceReference } from "@bernouy/ulvia-sources";
import type { createNativeSourceGateway } from "..";
import type { SourceCredentialStore } from "@bernouy/cms-gateway/source/credentials";
import { officialSourceIdentity } from "../../../../instances/system/execution/sources/identity";

/** Code-owned local composition only; installation state cannot choose executable code. */
export function localSourceMachine(options: {
    gateway: Awaited<ReturnType<typeof createNativeSourceGateway>>;
    credentials: Pick<SourceCredentialStore, "state">;
    code: readonly SourceReference[];
    sourceId: string;
    authorityId: string;
    endpoint: string;
}): SourceMachineCallerOptions {
    const source = options.code.find(({ sourceId }) => sourceId === options.sourceId);
    if (!source) {
        throw new Error("Native Source code is unavailable");
    }
    const { gateway } = options;
    return {
        scope: gateway.scope,
        source: parseSourceReference(source),
        routes: gateway.routes,
        invoker: gateway.invoker,
        credentials: options.credentials,
        receiver: {
            authorityId: options.authorityId,
            accountId: gateway.scope.instanceId,
            endpoint: options.endpoint,
            runtimeInstanceId: officialSourceIdentity({
                ...gateway.scope,
                sourceId: source.sourceId,
                installationId: "mounted",
            }).runtimeInstanceId,
        },
    };
}
