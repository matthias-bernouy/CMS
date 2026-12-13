import { defineSource, implementSource } from "@bernouy/ulvia-sdk";
import { compileSource } from "@bernouy/ulvia-sdk/build";
import { createSource } from "@bernouy/ulvia-sdk/runtime";
import type { SourceRecoveredOperationAuthorization, ProviderOperationRegistration } from "@bernouy/ulvia-sdk/runtime";
import { ProviderOperationExecutor } from "@bernouy/ulvia-provider";
import { createSourceOperationAdapter } from "@bernouy/ulvia-provider/sources";
import type { ProviderOperationStore } from "@bernouy/ulvia-provider";
import { signSourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import type { SourceInvocationClaims } from "@bernouy/cms-gateway/source/protocol";
import { notesSource } from "../../../../../../platform/sdk/tests/sources/support";
import { sourceRuntimeFixture } from "../../../../../../platform/sdk/tests/sources/runtime/fixture";

const secret = "native-source-durable-recovery-secret-" + "x".repeat(32);
export async function nativeOperationFixture(store: ProviderOperationStore) {
    const control = {
        held: true,
        allowed: true,
        effects: 0,
        guard: async () => {},
        authorize: async (_request: SourceRecoveredOperationAuthorization) => true,
    };
    const base = notesSource();
    const source = defineSource({
        ...base,
        capabilities: [
            base.capabilities[0],
            {
                ...base.capabilities[1],
                behavior: { ...base.capabilities[1].behavior, execution: "operation", idempotency: "keyed" },
                bindings: base.capabilities[1].bindings.map((binding) => ({
                    ...binding,
                    response: { ...binding.response, successStatuses: [202] },
                })),
                authorize: () => control.guard(),
            },
        ],
    });
    const build = await compileSource(implementSource(source));
    const f = await sourceRuntimeFixture(build, secret);
    const phases: SourceRecoveredOperationAuthorization[] = [];
    async function mount(queueStore: ProviderOperationStore = store) {
        const heldStore = new Proxy(queueStore, {
            get(target, property) {
                if (property === "claim") {
                    return (...args: Parameters<ProviderOperationStore["claim"]>) =>
                        control.held ? Promise.resolve(false) : target.claim(...args);
                }
                const value = Reflect.get(target, property);
                return typeof value === "function" ? value.bind(target) : value;
            },
        });
        const executor = new ProviderOperationExecutor(heldStore);
        const adapter = createSourceOperationAdapter(executor);
        const registrations: ProviderOperationRegistration[] = [];
        const options = {
            ...f.options,
            authorize: async () => control.allowed,
            authorizeRecoveredOperation: async (request: SourceRecoveredOperationAuthorization) => {
                phases.push(request);
                return control.allowed && (await control.authorize(request));
            },
            operations: {
                register(operation: ProviderOperationRegistration) {
                    registrations.push(operation);
                    adapter.register(operation);
                },
                enqueue: adapter.enqueue,
            },
        };
        const runtime = await createSource(
            build,
            {
                notes: {
                    read: () => "",
                    write: () => {
                        control.effects++;
                    },
                },
            },
            options,
        );
        const call = (patch: Partial<SourceInvocationClaims> = {}) => {
            const claims = f.claims("notes.write", {
                actor: { kind: "administrator", subjectId: "stable-alias" },
                ...patch,
            });
            return runtime.fetch(
                new Request("https://notes.example.com/notes", {
                    method: "POST",
                    headers: {
                        "content-type": "application/json",
                        "x-ulvia-request-id": claims.requestId,
                        "idempotency-key": "native-operation",
                        authorization: `Bearer ${signSourceInvocationToken(secret, claims)}`,
                    },
                    body: '{"text":"queued"}',
                }),
            );
        };
        return { executor, registrations, options, call };
    }
    return { ...f, control, store, phases, mount };
}
