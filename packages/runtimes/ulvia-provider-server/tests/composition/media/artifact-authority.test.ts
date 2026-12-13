import { currentTraceContext } from "@bernouy/logging/tracing";
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { agentGateway } from "../../../src/runtime/instances/composition/execution/agent/gateway";
import { authorityFixture } from "../workspaces/authority.fixture";
const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
    "base64",
);
const descriptor = { path: "/workspace/reference.png", label: "Untrusted caption", contentType: "image/png" };
async function fixture() {
    const f = authorityFixture();
    f.version("2.2.0");
    f.context.trace = { traceId: crypto.randomUUID(), spanId: crypto.randomUUID() };
    const contextJson = await f.authority.retain(f.context);
    let uploads = 0;
    const invoke = f.gateway.invoker.invoke;
    f.gateway.invoker.invoke = async (input) => {
        if (input.contractId === "ulvia/llm") {
            expect(currentTraceContext()?.traceId).toBe(f.context.trace!.traceId);
            expect(input.actor).toMatchObject({ kind: "provider", installationId: "source" });
            if (input.capabilityId === "media.upload") {
                uploads++;
                expect(Buffer.from(await new Response(input.binaryBody!.stream).arrayBuffer())).toEqual(png);
            }
            return { kind: "success", requestId: "media", output: {} };
        }
        return invoke(input);
    };
    const client = agentGateway({
        gateway: f.gateway,
        authority: f.authority,
        assertTask: () => f.authority.current(contextJson),
        contextJson,
        runId: crypto.randomUUID(),
        secret: async () => "server-only",
        signal: AbortSignal.timeout(10000),
        event: async () => {},
    });
    const artifact = (operation: unknown, value: unknown = descriptor) => client.bridge("artifact", [value, operation]);
    const begin = () =>
        artifact({
            action: "begin",
            contentType: "image/png",
            size: png.length,
            digest: `sha256:${createHash("sha256").update(png).digest("hex")}`,
        }) as Promise<{ id: string }>;
    return { f, client, artifact, begin, uploads: () => uploads };
}
test("artifact handles belong to one run and cannot be borrowed or given forged owner metadata", async () => {
    const a = await fixture(),
        b = await fixture();
    try {
        const transfer = await a.begin();
        const write = { action: "write", id: transfer.id, offset: 0, base64: png.toString("base64") };
        await expect(b.artifact(write)).rejects.toThrow();
        await expect(a.artifact(write, { ...descriptor, owner: "another-provider" })).rejects.toThrow();
        await a.artifact(write);
        expect(await a.artifact({ action: "commit", id: transfer.id })).toMatchObject({
            sourceVerified: false,
            attachment: { kind: "model-image" },
        });
        expect(a.uploads()).toBe(1);
        expect(b.uploads()).toBe(0);
        expect(a.client.images()).toHaveLength(1);
        expect(b.client.images()).toHaveLength(0);
    } finally {
        await a.client.close();
        await b.client.close();
    }
});
test("revoked user rights block an in-progress artifact before model upload", async () => {
    const a = await fixture();
    try {
        const transfer = await a.begin();
        await a.artifact({ action: "write", id: transfer.id, offset: 0, base64: png.toString("base64") });
        a.f.revoke();
        await expect(a.artifact({ action: "commit", id: transfer.id })).rejects.toThrow();
        expect(a.uploads()).toBe(0);
        expect(a.client.images()).toEqual([]);
    } finally {
        await a.client.close();
    }
});
