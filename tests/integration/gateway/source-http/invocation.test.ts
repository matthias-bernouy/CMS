import { expect, test } from "bun:test";
import { SourceCapabilityGateway } from "@bernouy/cms-gateway/source";
import type { SourceCommandAuditEvent } from "@bernouy/cms-gateway/source";
import { nativeHttpJourney } from "./fixture";

test("native generic invocation aliases identities, audits commands and fences live actor grants after DNS", async () => {
    const f = await nativeHttpJourney();
    try {
        let allow = true;
        const events: SourceCommandAuditEvent[] = [];
        const gateway = new SourceCapabilityGateway({
            scope: f.scope,
            routes: f.resolver,
            transport: f.transport,
            authorize: async () => allow,
            identities: {
                getOrCreate: async (scope, subjectId) => {
                    expect(scope.authorityId).toBe("example/retained-authority");
                    expect(subjectId).toBe("global-user-never-forwarded");
                    return "opaque-authority-alias";
                },
            },
            commandAudit: {
                append: async (value) => {
                    events.push(value);
                },
            },
        });
        const request = {
            ...f.scope,
            sourceId: f.pin.sourceId,
            capabilityId: "notes.read",
            actor: { kind: "anonymous" as const },
            input: {},
        };
        expect(await gateway.invoke(request)).toMatchObject({ kind: "success", output: { text: "before" } });
        const write = {
            ...request,
            capabilityId: "notes.write",
            actor: { kind: "administrator" as const, subjectId: "global-user-never-forwarded" },
            input: { text: "after" },
        };
        expect(await gateway.invoke(write)).toMatchObject({ kind: "success", output: true });
        expect(f.state()).toEqual({ text: "after", writes: 1 });
        expect(f.hooks.lastExchange!.claims.actor).toEqual({
            kind: "administrator",
            subjectId: "opaque-authority-alias",
        });
        expect(JSON.stringify(f.hooks.lastExchange!.claims)).not.toContain("global-user-never-forwarded");
        expect(events.map(({ stage }) => stage)).toEqual(["started", "completed"]);
        f.hooks.afterDns = async () => {
            allow = false;
        };
        await expect(gateway.invoke({ ...write, input: { text: "refused" } })).rejects.toHaveProperty(
            "code",
            "not_authorized",
        );
        expect(events.map(({ stage }) => stage)).toEqual(["started", "completed", "started", "rejected"]);
        expect(f.state()).toEqual({ text: "after", writes: 1 });
    } finally {
        await f.close();
    }
});
