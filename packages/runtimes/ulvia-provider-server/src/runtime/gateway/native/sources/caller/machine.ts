import { assertSourceScope, parseSourceReference } from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import type { SourceMachineCallerOptions, ScopedSourceCallOptions } from "./interfaces";
import { captureSourceCallOptions } from "./options";
import { currentTraceContext } from "@bernouy/logging/tracing";

/** Private code-bound background port. Browser/delegated work must use the verified SDK-context caller instead. */
export function createSourceMachineCaller(value: SourceMachineCallerOptions) {
    const scope = Object.freeze({ instanceId: value.scope.instanceId, siteId: value.scope.siteId });
    assertSourceScope(scope, scope);
    const source = parseSourceReference(value.source);
    const receiver = Object.freeze({ ...value.receiver });
    const resolve = value.routes.resolve.bind(value.routes);
    const state = value.credentials.state.bind(value.credentials);
    const invoke = value.invoker.invoke.bind(value.invoker);
    return Object.freeze({
        async invoke(
            sourceId: string,
            capabilityId: string,
            input: unknown,
            supplied: ScopedSourceCallOptions,
            causation?: readonly string[],
        ) {
            const eventCausation =
                causation === undefined
                    ? undefined
                    : deepFreeze(parseStrictJson(canonicalizeIJson(causation, 4), 8192, 4));
            if (
                eventCausation !== undefined &&
                (!Array.isArray(eventCausation) ||
                    eventCausation.length > 32 ||
                    eventCausation.some((hash) => typeof hash !== "string" || !/^[a-f0-9]{64}$/u.test(hash)))
            ) {
                throw new TypeError("Invalid background Event ancestry");
            }
            const activeTrace = currentTraceContext();
            const trace = activeTrace ? Object.freeze({ ...activeTrace }) : undefined;
            const body = deepFreeze(parseStrictJson(canonicalizeIJson(input, 64), 64 * 1024 * 1024, 64));
            const options = captureSourceCallOptions(supplied);
            if (options.authority !== "source") {
                throw new Error("Background Source calls require explicit machine intent");
            }
            const origin = await resolve(scope, source.sourceId);
            const installed = origin?.installation.installation;
            if (
                !installed ||
                !installed.gatewayCredentialRef ||
                canonicalizeIJson(installed.approval.source) !== canonicalizeIJson(source) ||
                installed.authorityId !== receiver.authorityId ||
                installed.accountId !== receiver.accountId ||
                installed.runtimeInstanceId !== receiver.runtimeInstanceId ||
                installed.endpoint !== receiver.endpoint
            ) {
                throw new Error("Background Source origin no longer belongs to the mounted code/account");
            }
            const identity = {
                ...scope,
                sourceId: source.sourceId,
                installationId: installed.id,
                direction: "return" as const,
                credentialRef: installed.gatewayCredentialRef,
            };
            const credential = await state(identity);
            if (
                !credential ||
                credential.status !== "active" ||
                canonicalizeIJson(credential.identity) !== canonicalizeIJson(identity)
            ) {
                throw new Error("Background Source return authority is unavailable");
            }
            const { authority: _authority, ...request } = options;
            return invoke({
                ...request,
                ...scope,
                sourceId,
                capabilityId,
                input: body,
                actor: {
                    kind: "source",
                    source,
                    installationId: installed.id,
                    credentialFingerprint: credential.fingerprint,
                },
                ...(trace ? { trace } : {}),
                ...(eventCausation ? { eventCausation: eventCausation as readonly string[] } : {}),
            });
        },
    });
}
