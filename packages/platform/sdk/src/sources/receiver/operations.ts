import type { SourceRuntimeOptions } from "../interfaces";
import type { SourceInvocationVerifier } from "@bernouy/cms-gateway/source/protocol";
import { SourceInvocationRefused } from "@bernouy/cms-gateway/source/protocol";
import { executionPrincipal } from "@bernouy/cms-gateway/provider/server";
import type { StoredOperationAuthorization } from "ulvia-sdk/interfaces/runtime";
import { recordedSourceAuthority } from "./authorization";

/** Persisted provenance identifies intent; current installation and host grants authorize every worker phase. */
export function sourceRecoveredOperationAuthorization(
    verifier: SourceInvocationVerifier,
    options: SourceRuntimeOptions,
): StoredOperationAuthorization {
    return async (input, context, capabilityId, phase) => {
        const now = options.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
        if (
            context.siteId !== options.scope.siteId ||
            context.providerId !== options.scope.authorityId ||
            context.invocation?.instanceId !== options.scope.instanceId ||
            context.controlAuthority ||
            context.delegation ||
            !context.sourceInvocation ||
            context.sourceInvocation.delegation ||
            !options.authorizeRecoveredOperation
        ) {
            throw new SourceInvocationRefused();
        }
        executionPrincipal(context, capabilityId);
        const claims = verifier.checkRecordedClaims(context.sourceInvocation, now());
        if (context.invocation.bindingId !== claims.binding.id) {
            throw new SourceInvocationRefused();
        }
        const current = await options.installations.get({
            instanceId: claims.instanceId,
            siteId: claims.siteId,
            sourceId: claims.source.sourceId,
            installationId: claims.installationId,
        });
        if (!current) {
            throw new SourceInvocationRefused();
        }
        const target = verifier.checkRecorded(claims, current, now());
        if (target.capability.behavior.execution !== "operation") {
            throw new SourceInvocationRefused();
        }
        if (
            !(await options.authorizeRecoveredOperation(Object.freeze({ ...target, input, phase }))) ||
            !(await recordedSourceAuthority(target, options))
        ) {
            throw new SourceInvocationRefused();
        }
        context.signal?.throwIfAborted();
    };
}
