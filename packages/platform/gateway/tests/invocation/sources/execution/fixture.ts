import { SourceCapabilityGateway } from "@bernouy/cms-gateway/source";
import type {
    SourceGatewayOptions,
    SourceCommandAuditEvent,
    SourceGatewayInvocation,
    SourceGatewayDispatch,
} from "@bernouy/cms-gateway/source";
import type { GatewayTransportResponse } from "cms-gateway/invocation/interfaces/Invocation";
import { sourceFixture } from "../../../../../sources/tests/fixture";
import { routingFixture } from "../fixture";

export async function executionFixture(patch: Record<string, unknown> = {}) {
    const f = await routingFixture();
    const release = await sourceFixture();
    const capability = { ...release.capabilities[0]!, ...patch };
    if (capability.behavior.effect === "command" && !Object.hasOwn(patch, "bindings")) {
        capability.bindings = release.capabilities[0]!.bindings.map((binding) => ({ ...binding, method: "POST" }));
    }
    await f.add("example/notes", { capabilities: [capability] });
    await f.review();
    const events: SourceCommandAuditEvent[] = [];
    const order: string[] = [];
    const hooks: {
        allow: boolean;
        beforeFence?: () => Promise<void>;
        send?: (value: SourceGatewayDispatch) => Promise<GatewayTransportResponse>;
        last?: SourceGatewayDispatch;
    } = { allow: true };
    let effects = 0;
    const options: SourceGatewayOptions = {
        scope: f.scope,
        routes: f.resolver,
        authorize: async () => {
            order.push("authorize");
            return hooks.allow;
        },
        identities: {
            getOrCreate: async (scope, subjectId) => {
                order.push("identity");
                if (scope.authorityId !== "ulvia/primary-provider" || subjectId !== "global-user-never-forwarded") {
                    throw new Error("Unexpected CMS identity scope");
                }
                return "stable-authority-alias";
            },
        },
        commandAudit: {
            append: async (event) => {
                order.push(event.stage);
                events.push(event);
            },
        },
        now: () => "2026-12-12T00:00:01Z",
        transport: {
            sendForGateway: async (value) => {
                hooks.last = value;
                if (hooks.send) {
                    return hooks.send(value);
                }
                await hooks.beforeFence?.();
                await value.authorizeDispatch();
                value.onDispatch();
                order.push("dispatch");
                effects++;
                return { output: true };
            },
        },
    };
    const invocation: SourceGatewayInvocation = {
        ...f.scope,
        sourceId: "example/notes",
        capabilityId: capability.id,
        actor: { kind: "anonymous" },
        input: {},
    };
    return {
        ...f,
        options,
        invocation,
        hooks,
        events,
        order,
        effects: () => effects,
        gateway: (overrides: Partial<SourceGatewayOptions> = {}) =>
            new SourceCapabilityGateway({ ...options, ...overrides }),
    };
}
export const command = { behavior: { effect: "command", execution: "sync", sensitive: true, idempotency: "natural" } };
