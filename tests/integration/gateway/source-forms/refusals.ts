import { expect } from "bun:test";
import type { Db } from "mongodb";
import type { SourceSelectionSummary } from "@bernouy/repository/sources/runtime";
import { signSourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import type { ordinarySourceHostFixture } from "../source-host/fixture";
import type { createNativeSourceGateway } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/gateway/native/sources";

export async function assertFormRefusals(
    f: Awaited<ReturnType<typeof ordinarySourceHostFixture>>,
    gateway: Awaited<ReturnType<typeof createNativeSourceGateway>>,
    db: Db,
    administrator: string,
    input: Record<string, unknown>,
) {
    const scope = gateway.scope;
    const route = (await gateway.routes.resolve(scope, "ulvia/cms.forms"))!;
    const installed = route.installation.installation;
    const key = await f.sourceCredentials.read({
        ...scope,
        sourceId: "ulvia/cms.forms",
        installationId: installed.id,
        direction: "forward",
        credentialRef: installed.credentialRef,
    });
    const now = Math.floor(Date.now() / 1000);
    const requestId = crypto.randomUUID();
    const token = signSourceInvocationToken(key!.secret, {
        protocol: "ulvia-source-invocation/v1",
        ...scope,
        requestId,
        runtimeInstanceId: installed.runtimeInstanceId,
        accountId: installed.accountId,
        installationId: installed.id,
        authorityDigest: route.installation.authorityDigest,
        source: installed.approval.source,
        requested: route.requested,
        capabilityId: "forms.submit-v2",
        binding: { id: "http", transport: "http" },
        actor: {
            kind: "administrator",
            subjectId: await gateway.identities.getOrCreate({ authorityId: installed.authorityId }, administrator),
        },
        issuedAt: now,
        expiresAt: now + 30,
    });
    const before = await db.collection("form_submissions").countDocuments();
    const forged = await fetch(new URL("/forms/v2/submit", f.origin), {
        method: "POST",
        headers: {
            authorization: `Bearer ${token}`,
            "content-type": "application/json",
            "x-ulvia-request-id": requestId,
        },
        body: JSON.stringify({ ...input, attemptId: crypto.randomUUID() }),
    });
    expect(forged.status).toBe(403);
    await forged.body?.cancel();
    const actor = { kind: "administrator" as const, subjectId: administrator };
    const invoke = (sourceId: string, capabilityId: string, body: unknown) =>
        gateway.invoker.invoke({ ...scope, sourceId, capabilityId, actor, input: body });
    expect(
        await invoke("ulvia/cms.forms", "forms.submit-v2", {
            ...input,
            attemptId: crypto.randomUUID(),
            answers: [{ fieldId: "message", kind: "text", text: "" }],
        }),
    ).toMatchObject({ kind: "declared-error", errorCode: "INVALID_INPUT" });
    const selected = await invoke("ulvia/cms.installations", "sources.selections.get", {});
    if (selected.kind !== "success") {
        throw new Error("Native selections unavailable");
    }
    const selection = selected.output as SourceSelectionSummary;
    await invoke("ulvia/cms.installations", "sources.selections.replace", {
        expectedRevision: selection.revision,
        selections: selection.selections,
        grants: {
            ...selection.grants,
            denied: [...selection.grants.denied, { sourceId: "ulvia/cms.events", capabilityId: "initiators.capture" }],
        },
    });
    try {
        expect(
            await invoke("ulvia/cms.forms", "forms.submit-v2", { ...input, attemptId: crypto.randomUUID() }),
        ).toMatchObject({ kind: "declared-error", errorCode: "SUBMISSION_NOT_ALLOWED" });
        expect(await db.collection("form_submissions").countDocuments()).toBe(before);
        await expect(
            gateway.invoker.invoke({
                ...scope,
                instanceId: "foreign-cms",
                sourceId: "ulvia/cms.forms",
                capabilityId: "forms.submit-v2",
                actor,
                input,
            }),
        ).rejects.toBeDefined();
        await expect(
            gateway.invoker.invoke({
                ...scope,
                siteId: "foreign-site",
                sourceId: "ulvia/cms.forms",
                capabilityId: "forms.submit-v2",
                actor,
                input,
            }),
        ).rejects.toBeDefined();
        expect(await db.collection("form_submissions").countDocuments()).toBe(before);
    } finally {
        const current = await invoke("ulvia/cms.installations", "sources.selections.get", {});
        if (current.kind !== "success") {
            throw new Error("Native selection restoration unavailable");
        }
        await invoke("ulvia/cms.installations", "sources.selections.replace", {
            expectedRevision: (current.output as SourceSelectionSummary).revision,
            selections: selection.selections,
            grants: selection.grants,
        });
    }
}
