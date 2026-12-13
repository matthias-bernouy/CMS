import { z } from "@bernouy/ulvia-sdk";
import type { Db } from "mongodb";
import type { FieldCrypto } from "@bernouy/envelope-crypto";
import { PrivateRecords } from "./private";
const schema = z.strictObject({
    format: z.literal("agent-workspace/v1"),
    workspaceId: z.uuid(),
    privateOwner: z.string().min(1).max(512),
    conversationId: z.uuid(),
});
type Claim = z.infer<typeof schema>;
/** Durable private association prevents a delayed generic job from acquiring a later Agent run's bridge. */
export async function agentWorkspaceClaims(db: Db, crypto: FieldCrypto, instanceId: string) {
    const records = new PrivateRecords<Claim>(db, "agent_workspace_claims", instanceId, crypto, 4096);
    await records.init();
    return {
        async claim(source: string, value: Claim) {
            value = schema.parse(value);
            if (await records.insert(source, value.workspaceId, 1, value)) {
                return;
            }
            const previous = await records.get(source, value.workspaceId);
            if (!previous || JSON.stringify(schema.parse(previous)) !== JSON.stringify(value)) {
                throw new Error("Private workspace association conflict");
            }
        },
        async protected(source: string, id: string) {
            const value = await records.get(source, id);
            if (!value) {
                return false;
            }
            if (schema.parse(value).workspaceId !== id) {
                throw new Error("Private workspace association mismatch");
            }
            return true;
        },
    };
}
