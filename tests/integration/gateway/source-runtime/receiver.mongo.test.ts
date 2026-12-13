import { beforeAll, afterAll, describe, test, expect } from "bun:test";
import type { SourceAuthorizationRequest } from "@bernouy/ulvia-sdk/runtime";
import { nativeRuntimeFixture } from "./fixture";
import { contentMongo } from "../../content/mongo";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")("production native SDK receiver grants", () => {
    let mongo: Awaited<ReturnType<typeof contentMongo>>;
    beforeAll(async () => {
        mongo = await contentMongo();
    }, 30_000);
    afterAll(async () => {
        await mongo?.close();
    }, 30_000);

    test("membership or realm revocation after Gateway dispatch is independently refused before the Source effect", async () => {
        for (const change of ["membership", "realm"] as const) {
            const f = await nativeRuntimeFixture(mongo.client.db(`receiver_${crypto.randomUUID()}`));
            try {
                f.state.beforeReceiver = async (sourceId, capabilityId) => {
                    if (sourceId === "example/notes" && capabilityId === "notes.write") {
                        if (change === "membership") {
                            f.state.browser.enabled = false;
                        } else {
                            f.state.active = false;
                        }
                    }
                };
                await expect(
                    f.gateway().invoker.invoke({
                        ...f.scope,
                        sourceId: "example/notes",
                        capabilityId: "notes.write",
                        input: { text: "must-not-write" },
                        actor: { kind: "administrator", subjectId: "cms-user", authorizationRevision: 1 },
                    }),
                ).rejects.toHaveProperty("code", "outcome_unknown");
                expect(f.state.writes).toBe(0);
                expect(
                    await f.db
                        .collection("cms_source_command_audit")
                        .countDocuments({ "event.stage": "outcome-unknown" }),
                ).toBe(1);
            } finally {
                await f.close();
            }
        }
    });

    test("trusted stored-target grant inspection ignores wire expiry while current membership, exact target and realm remain mandatory", async () => {
        const f = await nativeRuntimeFixture(mongo.client.db(`receiver_${crypto.randomUUID()}`));
        try {
            let captured: SourceAuthorizationRequest | undefined;
            f.state.beforeReceiver = async (sourceId, capabilityId, target) => {
                if (sourceId === "example/notes" && capabilityId === "notes.write") {
                    captured = target;
                }
            };
            expect(
                (
                    await f.gateway().invoker.invoke({
                        ...f.scope,
                        sourceId: "example/notes",
                        capabilityId: "notes.write",
                        input: { text: "before-expiry" },
                        actor: { kind: "administrator", subjectId: "cms-user", authorizationRevision: 1 },
                    })
                ).kind,
            ).toBe("success");
            const target = captured!;
            expect(target.claims.actor).not.toHaveProperty("subjectId", "cms-user");
            f.state.beforeReceiver = undefined;
            f.state.now += 40_000;
            await f.reopen();
            const authority = f.gateway().receiverAuthority;
            expect(await authority.authorize(target)).toBe(false);
            // This exercises the input-independent grant port; the SDK's separate worker verifier enforces operation execution mode.
            const stored = {
                claims: target.claims,
                installation: target.installation,
                capability: target.capability,
                owner: target.owner,
                input: { text: "stored" },
                phase: "prepare" as const,
            };
            expect(await authority.authorizeRecoveredOperation!(stored)).toBe(true);
            expect(f.state.writes).toBe(1);
            expect(
                await authority.authorizeRecoveredOperation!({
                    ...stored,
                    claims: { ...stored.claims, instanceId: "foreign-cms" },
                }),
            ).toBe(false);
            f.state.browser.enabled = false;
            expect(await authority.authorizeRecoveredOperation!(stored)).toBe(false);
            f.state.browser.enabled = true;
            f.state.active = false;
            expect(await authority.authorizeRecoveredOperation!({ ...stored, phase: "execute" })).toBe(false);
            expect(f.state.writes).toBe(1);
        } finally {
            await f.close();
        }
    });
});
