import { expect } from "bun:test";
import type { Db } from "mongodb";
import type { WorkflowDefinition } from "@bernouy/workflows";
import { signSourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import type { SourceInvocationActor } from "@bernouy/cms-gateway/source/protocol";
import type { ordinarySourceHostFixture } from "../source-host/fixture";
import type { createNativeSourceGateway } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/gateway/native/sources";

export const definition: WorkflowDefinition = {
    format: "ulvia-workflow/v1",
    parametersSchema: { type: "object", properties: {}, required: [] },
    inputSchema: { type: "object", properties: {}, required: [] },
    outputSchema: { type: "boolean" },
    entry: "create",
    steps: [
        {
            id: "create",
            kind: "call",
            target: { contractId: "ulvia/cms.content", capabilityId: "pages.create" },
            input: { kind: "literal", value: { path: "/native-workflow", title: "Native workflow" } },
            next: null,
            onError: {},
        },
    ],
    output: { kind: "literal", value: true },
};
export const eventDefinition: WorkflowDefinition = {
    ...definition,
    trigger: { kind: "event", contractId: "ulvia/cms.access", eventType: "account.created" },
    entry: "read",
    steps: [
        {
            id: "read",
            kind: "call",
            target: { contractId: "ulvia/cms.content", capabilityId: "pages.list" },
            input: { kind: "literal", value: {} },
            next: null,
            onError: {},
        },
    ],
};
export async function awaitRun(db: Db, filter: Record<string, unknown>) {
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
        const row = await db
            .collection("workflow_runs")
            .findOne(filter, { projection: { status: 1, failureCode: 1, failurePath: 1 } });
        if (row && ["succeeded", "failed", "suspended"].includes(row.status)) {
            expect(row).toMatchObject({ status: "succeeded" });
            return;
        }
        await Bun.sleep(100);
    }
    throw new Error("Native Workflow did not settle before its bounded fixture deadline");
}

/** Deliberately possesses the actual Source-owned forward key, without any accepted Core dispatch. */
export async function forgedWorkflowRequest(
    f: Awaited<ReturnType<typeof ordinarySourceHostFixture>>,
    gateway: Awaited<ReturnType<typeof createNativeSourceGateway>>,
    capabilityId: string,
    path: string,
    input: unknown,
    actor: SourceInvocationActor,
) {
    const route = (await gateway.routes.resolve(gateway.scope, "ulvia/cms.workflows"))!;
    const installed = route.installation.installation;
    const key = await f.sourceCredentials.read({
        ...gateway.scope,
        sourceId: "ulvia/cms.workflows",
        installationId: installed.id,
        direction: "forward",
        credentialRef: installed.credentialRef,
    });
    const now = Math.floor(Date.now() / 1000);
    const requestId = crypto.randomUUID();
    const token = signSourceInvocationToken(key!.secret, {
        protocol: "ulvia-source-invocation/v1",
        ...gateway.scope,
        requestId,
        runtimeInstanceId: installed.runtimeInstanceId,
        accountId: installed.accountId,
        installationId: installed.id,
        authorityDigest: route.installation.authorityDigest,
        source: installed.approval.source,
        requested: route.requested,
        capabilityId,
        binding: { id: "http", transport: "http" },
        actor,
        issuedAt: now,
        expiresAt: now + 30,
    });
    const response = await fetch(new URL(path, f.origin), {
        method: "POST",
        headers: {
            authorization: `Bearer ${token}`,
            "content-type": "application/json",
            "x-ulvia-request-id": requestId,
        },
        body: JSON.stringify(input),
    });
    expect(response.status).toBe(403);
    await response.body?.cancel();
}
