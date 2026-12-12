import { SourceCapabilityGateway } from "@bernouy/cms-gateway/source";
import type { SourceGatewayDispatch, SourceCommandAuditEvent, SourceGatewayOptions } from "@bernouy/cms-gateway/source";
import type { GatewayTransportResponse } from "cms-gateway/invocation/interfaces/Invocation";
import { authorityFixture } from "../../../../access/sources/authority.fixture";

export async function delegatedExecutionFixture(
    rootOverride: Record<string, unknown> = {},
    targetOverride: Record<string, unknown> = {},
) {
    const f = await authorityFixture(rootOverride, targetOverride);
    const events: SourceCommandAuditEvent[] = [];
    let root!: SourceGatewayDispatch;
    let target: SourceGatewayDispatch | undefined;
    let effects = 0;
    const hooks: { beforeTargetFence?: () => Promise<void>; rootResponse?: () => GatewayTransportResponse } = {};
    const options: SourceGatewayOptions = {
        scope: f.scope,
        routes: f.resolver,
        delegations: f.authority,
        authorize: async () => f.state.allow,
        identities: {
            getOrCreate: async (_scope, subjectId) => {
                if (subjectId !== "global-user") {
                    throw new Error("Wrong CMS subject");
                }
                return "stable-browser-alias";
            },
        },
        commandAudit: {
            append: async (event) => {
                events.push(event);
            },
        },
        now: () => new Date(f.state.now).toISOString(),
        transport: {
            sendForGateway: async (value) => {
                if (value.route.requested.sourceId === "example/notes") {
                    root = value;
                    await value.authorizeDispatch();
                    value.onDispatch();
                    if (hooks.rootResponse) {
                        return hooks.rootResponse();
                    }
                    const call = f.call(value.delegation!.ticket);
                    const result = await gateway.invoke({
                        ...f.scope,
                        sourceId: call.sourceId,
                        capabilityId: call.capabilityId,
                        input: {},
                        actor: { kind: "source", ...call.origin },
                        delegationTicket: call.ticket,
                    });
                    if (result.kind !== "success") {
                        throw new Error("Expected a delegated success");
                    }
                    return { output: result.output };
                }
                target = value;
                await hooks.beforeTargetFence?.();
                await value.authorizeDispatch();
                value.onDispatch();
                effects++;
                return { output: true };
            },
        },
    };
    const gateway = new SourceCapabilityGateway(options);
    const invocation = {
        ...f.scope,
        sourceId: "example/notes",
        capabilityId: "notes.available",
        actor: f.record.actor,
        input: {},
    };
    return {
        ...f,
        gateway,
        invocation,
        events,
        hooks,
        options,
        root: () => root,
        target: () => target,
        effects: () => effects,
    };
}
