import { Agents } from "@bernouy/agents";
import type { AgentOptions, AgentRecord, AgentStore } from "@bernouy/agents";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
export const context: ProviderCapabilityInvocationContext = {
    siteId: "site-a",
    providerId: "provider",
    requestId: "request",
    contractVersion: "1.0.0",
    subjectId: "admin-a",
};
export function fixture(ports: AgentOptions["ports"], workspace?: AgentOptions["workspace"]) {
    const records = new Map<string, AgentRecord>();
    const key = (owner: string, id: string) => JSON.stringify([owner, id]);
    let allowed = true;
    const store: AgentStore = {
        async head(owner, id) {
            const record = records.get(key(owner, id));
            return record ? { revision: record.conversation.revision, lease: structuredClone(record.lease) } : null;
        },
        async interrupted(hostId, epoch, before, limit) {
            return [...records.values()]
                .filter(
                    (r) =>
                        r.lease &&
                        r.lease.kind !== "workspace" &&
                        (r.lease.expiresAt <= before || (r.lease.hostId === hostId && r.lease.epoch !== epoch)),
                )
                .slice(0, limit)
                .map((r) => structuredClone(r));
        },
        async unsettled(_after, limit) {
            return {
                items: [...records.values()]
                    .filter((r) => r.conversation.runs.at(-1)?.usageUncertain)
                    .slice(0, limit)
                    .map((r) => structuredClone(r)),
                nextCursor: null,
            };
        },
        async get(owner, id) {
            return structuredClone(records.get(key(owner, id)) ?? null);
        },
        async insert(record) {
            const id = key(record.owner, record.conversation.id);
            if (records.has(id)) {
                return false;
            }
            records.set(id, structuredClone(record));
            return true;
        },
        async replace(record, expected) {
            const id = key(record.owner, record.conversation.id);
            if (records.get(id)?.conversation.revision !== expected) {
                return false;
            }
            records.set(id, structuredClone(record));
            return true;
        },
        async list(owner) {
            return {
                items: [...records.values()]
                    .filter((item) => item.owner === owner)
                    .map(({ conversation: c }) => ({
                        id: c.id,
                        revision: c.revision,
                        title: c.title,
                        createdAt: c.createdAt,
                        updatedAt: c.updatedAt,
                    })),
                nextCursor: null,
            };
        },
    };
    const administrator = async (ctx: ProviderCapabilityInvocationContext) => {
        if (!allowed || ctx.siteId !== "site-a" || !ctx.subjectId) {
            throw new Error("Forbidden");
        }
        return ctx.subjectId;
    };
    const options: AgentOptions = {
        store,
        ...(workspace ? { workspace } : {}),
        executor: { hostId: "host-a", epoch: "epoch-a" },
        ports,
        authority: {
            administrator,
            current: async (value) => {
                await administrator(JSON.parse(value));
            },
            retain: async (ctx) => JSON.stringify(ctx),
        },
        maximumSeconds: 30,
        limits: {
            maxSteps: 4,
            maxTokens: 1000,
            maxContextChars: 4096,
            maxCodeChars: 1024,
            maxOutputChars: 4096,
            maxResponseChars: 1024,
        },
        retain: () => () => {},
    };
    const agent = new Agents(options);
    return {
        agent,
        options,
        store,
        records,
        revoke: () => {
            allowed = false;
        },
    };
}
export async function finished(f: ReturnType<typeof fixture>, id: string) {
    const deadline = Date.now() + 5000;
    for (;;) {
        const record = await f.store.get("admin-a", id);
        if (record?.conversation.runs.at(-1)?.state !== "running") {
            return record!;
        }
        if (Date.now() > deadline) {
            throw new Error("Agent did not settle");
        }
        await Bun.sleep(10);
    }
}
