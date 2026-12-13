import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { authorityFixture } from "../workspaces/authority.fixture";
import { agentGateway } from "../../../src/runtime/instances/composition/execution/agent/gateway";
test("file transfer chunks stay private and only the complete upload reaches the authorized Gateway", async () => {
    const f = authorityFixture();
    f.version("2.0.0");
    f.context.invocation!.capabilityId = "runs.start";
    let resolutions = 0;
    const original = f.gateway.invoker.resolveContract.bind(f.gateway.invoker);
    f.gateway.invoker.resolveContract = async (input) => {
        resolutions++;
        const release = await original(input);
        return {
            ...release,
            release: {
                ...release.release,
                capabilities: release.release.capabilities.map((capability) =>
                    capability.id === "read-binary"
                        ? {
                              ...capability,
                              behavior: { effect: "query" as const, execution: "sync" as const, sensitive: true },
                          }
                        : capability,
                ),
            },
        };
    };
    const invoke = f.gateway.invoker.invoke.bind(f.gateway.invoker),
        bytes = Buffer.from("PRIVATE_BINARY_FILE_CONTENT"),
        calls: string[] = [],
        events: string[] = [];
    f.gateway.invoker.invoke = async (input) => {
        if (input.contractId !== "example/tools") {
            return invoke(input);
        }
        calls.push(input.capabilityId);
        if (input.capabilityId === "read-binary") {
            return {
                kind: "binary",
                stream: new Blob([bytes]).stream(),
                contentType: "image/png",
                contentLength: bytes.length,
            };
        }
        expect(input.binaryBody?.contentLength).toBe(bytes.length);
        expect(Buffer.from(await new Response(input.binaryBody!.stream).arrayBuffer())).toEqual(bytes);
        return { kind: "success", output: { saved: true } };
    };
    let authorizations = 0;
    const contextJson = await f.authority.retain(f.context),
        client = agentGateway({
            gateway: f.gateway,
            authority: f.authority,
            assertTask: () => {
                authorizations++;
                return f.authority.current(contextJson);
            },
            contextJson,
            runId: "file-transfer",
            secret: async () => "server-only",
            signal: AbortSignal.timeout(10000),
            event: async (type, text) => {
                events.push(`${type}:${text}`);
            },
        });
    const rpc = (capability: string, binary: unknown) =>
        client.bridge("call", ["example/tools", capability, {}, { binary }]);
    const file = (await rpc("read-binary", { action: "download" })) as { id: string };
    const chunk = (await rpc("read-binary", { action: "read", id: file.id, offset: 0 })) as { base64: string };
    expect(Buffer.from(chunk.base64, "base64")).toEqual(bytes);
    await rpc("read-binary", { action: "release", id: file.id });
    const upload = (await rpc("write", {
        action: "begin",
        size: bytes.length,
        contentType: "image/png",
        digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
    })) as { id: string };
    expect(calls).toEqual(["read-binary"]);
    const beforeChunk = { authorizations, resolutions };
    await rpc("write", { action: "write", id: upload.id, offset: 0, base64: chunk.base64 });
    expect(authorizations - beforeChunk.authorizations).toBe(1);
    expect(resolutions - beforeChunk.resolutions).toBe(0);
    expect(calls).toEqual(["read-binary"]);
    expect(await rpc("write", { action: "commit", id: upload.id })).toEqual({ saved: true });
    expect(calls).toEqual(["read-binary", "write"]);
    expect(events.join("\n")).not.toContain(bytes.toString());
    expect(events.join("\n")).not.toContain(bytes.toString("base64"));
    const second = (await rpc("read-binary", { action: "download" })) as { id: string };
    f.revoke();
    await expect(rpc("read-binary", { action: "read", id: second.id, offset: 0 })).rejects.toThrow();
    expect(calls).toEqual(["read-binary", "write", "read-binary"]);
    await client.close();
});
