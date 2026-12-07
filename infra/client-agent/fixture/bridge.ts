import { workflowTrace } from "../workflows/trace";
import { documentationKey } from "./documentation";
import { CapabilityMcpBinding } from "@bernouy/cms-gateway/mcp";
import { UlviaClient, UlviaClientError } from "@bernouy/ulvia-client";
import type { CapabilitySummary } from "@bernouy/ulvia-client";
import type { GatewayInvocation, GatewayResult } from "@bernouy/cms-gateway";
import type { Session } from "./session";
import type { Mission } from "./missions";
import { pageContent } from "./missions";
import type { Trace } from "./score";

export function createBridge(session: Session, current: () => Mission | undefined, traces: Trace[]) {
    const request = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
        if (traces.filter((trace) => trace.layer === "gateway").length >= 400) {
            throw new Error("Benchmark HTTP budget exceeded");
        }
        const original = new Request(input, init);
        const path = new URL(original.url).pathname;
        const start = performance.now();
        const update = path.endsWith("/pages/update") ? await original.clone().json() : undefined;
        const response = await fetch(original);
        const bytes = new Uint8Array(await response.arrayBuffer());
        const trace: Trace = {
            path,
            layer: "gateway",
            method: original.method,
            status: response.status,
            bytes: bytes.byteLength,
            durationMs: performance.now() - start,
        };
        if (path.endsWith("/client/capabilities")) {
            const params = new URL(original.url).searchParams;
            trace.signatureSearch = params.get("includeInput") === "true";
            trace.describedCapability = params.get("capabilityId") ?? undefined;
        }
        workflowTrace(trace, bytes);
        if (path.endsWith("/pages/get") && response.ok) {
            const page = JSON.parse(new TextDecoder().decode(bytes));
            trace.pageId = page.id;
            trace.pageRevision = page.revision;
        }
        if (update) {
            trace.pageId = update.id;
            trace.expectedRevision = update.expectedRevision;
        }
        if (path.endsWith("/documentation/get") && response.ok) {
            const guide = JSON.parse(new TextDecoder().decode(bytes));
            trace.documentationReference = documentationKey(guide.reference);
            trace.documentationTitle = guide.title;
            trace.documentationOffset = guide.offset;
            trace.documentationNextOffset = guide.nextOffset;
        }
        traces.push(trace);
        const mission = current();
        if (mission?.name === "conflict" && !mission.concurrent && path.endsWith("/pages/get") && response.ok) {
            const page = JSON.parse(new TextDecoder().decode(bytes));
            if (page.id === mission.pages[0]!.id) {
                mission.concurrent = true;
                await session.client.call("ulvia/cms.content", "pages.update", {
                    id: page.id,
                    expectedRevision: page.revision,
                    title: "Concurrent editor",
                    content: pageContent("Concurrent editor preserved"),
                });
            }
        }
        return new Response(bytes.byteLength ? bytes : null, { status: response.status, headers: response.headers });
    };
    const client = () =>
        new UlviaClient({
            origin: session.fixture.cmsUrl,
            token: () => current()?.token ?? session.pat.token,
            fetch: request as typeof fetch,
            timeoutMs: 60_000,
        });
    const definitions = new Map<string, CapabilitySummary>();
    for (const contract of session.contracts) {
        for (const capability of contract.release.capabilities) {
            definitions.set(`${contract.release.contractId}/${capability.id}`, {
                contractId: contract.release.contractId,
                contractName: contract.release.name,
                version: contract.release.version,
                releaseDigest: contract.digest,
                id: capability.id,
                description: capability.description ?? capability.id,
                access: capability.access,
                behavior: capability.behavior,
                docs: [],
                definitionJson: JSON.stringify({
                    ...capability,
                    mocks: undefined,
                    bindings: capability.bindings.filter((binding) => binding.transport === "http"),
                }),
            });
        }
    }
    const invoke = async (input: GatewayInvocation): Promise<GatewayResult> => {
        const description = definitions.get(`${input.contractId}/${input.capabilityId}`);
        if (!description) {
            throw new Error("Unknown exact benchmark capability");
        }
        if (!input.input || typeof input.input !== "object" || Array.isArray(input.input)) {
            throw new Error("Benchmark capability input must be an object");
        }
        const parameters = input.input as Readonly<Record<string, unknown>>;
        try {
            const options = { idempotencyKey: input.idempotencyKey };
            const definition = JSON.parse(description.definitionJson!);
            if (definition.output.type === "binary") {
                const response = await client().download(description, parameters, options);
                return {
                    kind: "binary",
                    requestId: crypto.randomUUID(),
                    stream: response.body!,
                    contentType: response.headers.get("content-type")!,
                };
            }
            return {
                kind: "success",
                requestId: crypto.randomUUID(),
                output: await client().invoke(description, parameters, options),
            };
        } catch (error) {
            if (error instanceof UlviaClientError) {
                return {
                    kind: "declared-error",
                    requestId: error.requestId ?? crypto.randomUUID(),
                    errorCode: error.code,
                    retryable: error.retryable,
                    output: error.output,
                };
            }
            throw error;
        }
    };
    const binding = new CapabilityMcpBinding({
        contracts: async () => session.contracts,
        invoker: { invoke },
        inlineImageBytes: 4 * 1024 * 1024,
    });
    const context = { siteId: "default", actor: { kind: "administrator" as const, subjectId: "benchmark" } };
    return {
        async proxy(incoming: Request) {
            const url = new URL(incoming.url);
            const headers = new Headers(incoming.headers);
            headers.delete("host");
            headers.delete("connection");
            return request(session.fixture.cmsUrl + url.pathname + url.search, {
                method: incoming.method,
                headers,
                body: ["GET", "HEAD"].includes(incoming.method) ? undefined : await incoming.arrayBuffer(),
            });
        },
        async mcp(message: { id?: unknown; method: string; params?: Record<string, any> }) {
            const params = message.params ?? {};
            let result: unknown = {};
            if (message.method === "initialize") {
                result = {
                    protocolVersion: "2025-11-25",
                    capabilities: { tools: {} },
                    serverInfo: { name: "ulvia-benchmark", version: "1.0.0" },
                    instructions:
                        "Use selected-release documentation search and read before unfamiliar work. Preserve expected revisions and verify results. Inputs use each tool's declared schema.",
                };
            } else if (message.method === "tools/list") {
                result = await binding.list(context, params.cursor);
            } else if (message.method === "tools/call") {
                result = await binding.call(params.name, params.arguments, context);
            } else if (!message.method.startsWith("notifications/") && message.method !== "ping") {
                return { jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "Method not supported" } };
            }
            if (message.id === undefined) {
                return null;
            }
            return { jsonrpc: "2.0", id: message.id, result };
        },
    };
}
