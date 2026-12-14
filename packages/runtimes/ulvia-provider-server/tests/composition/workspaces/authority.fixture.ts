import { GatewayError } from "@bernouy/cms-gateway";
import { expect } from "bun:test";
import { agentAuthority } from "../../../src/runtime/instances/composition/execution/agent/authority";
import type { ExecutionGateway } from "../../../src/runtime/instances/composition/execution/access/sources";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
type Gateway = ExecutionGateway;
export function authorityFixture() {
    let version = "1.2.0",
        toolVersion = "1.0.0",
        errorCode = "STALE_TARGET",
        allowed = true,
        authorizationRevision = 1,
        dispatches = 0,
        response: "success" | "refused" | "lost" = "success";
    const context: ProviderCapabilityInvocationContext = {
        providerId: "local",
        siteId: "site",
        subjectId: "signed-subject",
        requestId: "request",
        contractVersion: version,
        invocation: {
            contractId: "ulvia/agents",
            capabilityId: "runs.create",
            bindingId: "http",
            instanceId: "instance",
        },
    };
    const route = () => ({
        selection: { installationId: "source" },
        source: { release: { sourceId: "ulvia/agents" } },
        requested: { digest: "sha256:" + "a".repeat(64), version },
        installation: {
            authorityDigest: "sha256:" + "b".repeat(64),
            installation: { accountId: "instance", authorityId: "local" },
        },
    });
    const gateway = {
        siteId: "site",
        scope: { instanceId: "instance", siteId: "site" },
        selectedIds: async () => ["example/tools"],
        assertCurrent: async () => {},
        inspectActor: async () =>
            allowed ? { kind: "administrator", subjectId: "human", authorizationRevision } : null,
        machine: async () => ({
            kind: "source",
            source: { sourceId: "ulvia/agents", version, digest: "sha256:" + "a".repeat(64) },
            installationId: "source",
            credentialFingerprint: "test",
        }),
        identities: { resolve: async () => "human" },
        routes: { resolve: async () => route(), isCurrent: async () => true },
        delegations: {
            issue: async (input: Record<string, unknown>) => {
                expect(input.actor).toEqual({ kind: "administrator", subjectId: "human", authorizationRevision: 1 });
                return { ticket: "fresh-delegation-ticket" };
            },
            close: async () => {},
        },
        invoker: {
            resolveContract: async ({ contractId }: { contractId: string }) => {
                if (contractId === "ulvia/browser") {
                    throw new GatewayError("not_selected", "Withdrawn protocol");
                }
                return {
                    expectedTarget: {
                        installationId: "tools-installation",
                        requested: { sourceId: contractId, version: toolVersion, digest: "sha256:" + "d".repeat(64) },
                    },
                    digest: `sha256:${"c".repeat(64)}`,
                    release: {
                        contractId,
                        version: toolVersion,
                        name: "Tools",
                        capabilities: [
                            "write",
                            "read",
                            "unkeyed",
                            "read-binary",
                            "sessions.create",
                            "sessions.close",
                            "sessions.get",
                            "sessions.screenshot",
                            "pages.create",
                            "pages.update",
                            "pages.get",
                            "pages.publish",
                            "install-collection",
                        ].map((id) => ({
                            id,
                            access: "admin",
                            behavior:
                                id === "read" || id === "pages.get" || id === "sessions.get"
                                    ? { effect: "query", sensitive: true }
                                    : {
                                          effect: "command",
                                          sensitive: true,
                                          execution: "sync",
                                          idempotency: id === "unkeyed" ? "none" : "keyed",
                                      },
                            input: {},
                            output: {},
                            bindings: [{ transport: "http", method: "POST", path: "/write" }],
                        })),
                    },
                };
            },
            invoke: async (input: Record<string, unknown>) => {
                expect(input.actor).toMatchObject({ kind: "source", installationId: "source" });
                expect(input.delegationTicket).toBe("fresh-delegation-ticket");
                dispatches++;
                if (response === "lost") {
                    throw new Error("Transport outcome lost");
                }
                if (response === "refused") {
                    return {
                        kind: "declared-error",
                        errorCode,
                        output: { message: "Read the current revision" },
                        retryable: false,
                    };
                }
                return {
                    kind: "success",
                    output: input.capabilityId === "sessions.create" ? { id: "own-session" } : { saved: true },
                };
            },
        },
    } as unknown as Gateway;
    const authority = agentAuthority(gateway, "instance", "local", () => {});
    return {
        authority,
        context,
        gateway,
        dispatches: () => dispatches,
        response: (value: typeof response, code = "STALE_TARGET") => {
            response = value;
            errorCode = code;
        },
        toolVersion: (value: string) => {
            toolVersion = value;
        },
        version: (value: string) => {
            version = value;
            context.contractVersion = value;
        },
        revoke: () => {
            allowed = false;
        },
        changeRights: () => {
            authorizationRevision++;
        },
    };
}
