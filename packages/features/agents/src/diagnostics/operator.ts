import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import { capabilitiesFor, defineFeature, z, contractString } from "@bernouy/ulvia-sdk";
import { AgentError } from "../core/errors";
import { pageInput, page, partInput, part, uuid, feedback } from "./schemas";
import { conversation } from "../schemas/public";
import type { EvidencePageInput, EvidencePage, EvidencePartInput, EvidencePart, Feedback } from "./interfaces";
export const AGENT_OPERATOR_CONTRACT = "ulvia/agents.operator";
export interface AgentOperatorServices {
    agentOperator?: {
        feedback(
            instanceId: string,
            input: { conversationId: string; ownerRef: string; cursor?: string; limit?: number },
        ): Promise<{ items: Feedback[]; nextCursor: string | null }>;
        conversations(
            instanceId: string,
            input: { cursor?: string; limit?: number },
        ): Promise<{
            items: {
                id: string;
                title: string;
                revision: number;
                createdAt: string;
                updatedAt: string;
                ownerRef: string;
            }[];
            nextCursor: string | null;
        }>;
        conversation(
            instanceId: string,
            conversationId: string,
            ownerRef: string,
        ): Promise<{ conversation: z.infer<typeof conversation>; checkpointJson: string | null }>;
        list(instanceId: string, input: EvidencePageInput & { ownerRef: string }): Promise<EvidencePage>;
        part(instanceId: string, input: EvidencePartInput & { ownerRef: string }): Promise<EvidencePart>;
    };
}
const text = (maxLength: number) => contractString({ maxLength });
const instanceId = text(128);
const define = capabilitiesFor<AgentOperatorServices>();
const errors = Object.fromEntries(
    ["INVALID_INPUT", "FORBIDDEN", "NOT_FOUND", "CORE_UNAVAILABLE"].map((code) => [
        code,
        { retryable: code === "CORE_UNAVAILABLE", output: z.strictObject({ message: text(2048) }) },
    ]),
);
const binding = (name: string) => [
    {
        id: "http",
        transport: "http" as const,
        method: "QUERY" as const,
        path: `/ulvia/operator/agents/${name}`,
        input: { body: true as const },
        response: {
            successStatuses: [200],
            contentTypes: ["application/json"],
            errorStatuses: { INVALID_INPUT: 422, FORBIDDEN: 403, NOT_FOUND: 404, CORE_UNAVAILABLE: 503 },
        },
    },
];
const authorize = ({ context }: { context: ProviderCapabilityInvocationContext }) => {
    if (
        context.siteId !== "cluster-logs" ||
        context.invocation?.instanceId !== "instance:cluster-logs" ||
        context.invocation.contractId !== AGENT_OPERATOR_CONTRACT ||
        context.systemServiceId !== "cluster-operator" ||
        context.subjectId ||
        context.sourceInstallationId ||
        context.controlAuthority ||
        context.connectionId
    ) {
        throw new AgentError("FORBIDDEN");
    }
};
const available = (services: AgentOperatorServices) => {
    if (!services.agentOperator) {
        throw new AgentError("CORE_UNAVAILABLE");
    }
    return services.agentOperator;
};
export const agentOperatorFeature = defineFeature({
    contractId: AGENT_OPERATOR_CONTRACT,
    version: "1.1.1",
    publisherId: "ulvia",
    name: "Agent operator diagnostics",
    description:
        "Read-only host-operator access to private conversation diagnostics. CMS administrator and Provider credentials grant no access.",
    catalogue: { icon: "activity", categories: ["infrastructure"] },
    documents: new URL("../../operator-docs/", import.meta.url),
    capabilities: [
        define({
            id: "feedback.list",
            description: "Read private run feedback through host operator authority with bounded pagination.",
            access: "admin",
            behavior: { effect: "query", execution: "sync", sensitive: true },
            input: z.strictObject({
                instanceId,
                conversationId: uuid,
                ownerRef: text(512),
                cursor: uuid.optional(),
                limit: z.int().min(1).max(50).optional(),
            }),
            output: z.strictObject({ items: z.array(feedback).max(50), nextCursor: uuid.nullable() }),
            errors,
            bindings: binding("feedback/list"),
            docs: ["diagnostics.md"],
            authorize,
            execute: ({ services, input }) => {
                const { instanceId, ...rest } = input;
                return available(services).feedback(instanceId, rest);
            },
        }),
        define({
            id: "conversations.list",
            description:
                "List a bounded instance page for the authenticated host operator. No tenant identity can select this scope.",
            access: "admin",
            behavior: { effect: "query", execution: "sync", sensitive: true },
            input: z.strictObject({
                instanceId,
                cursor: text(24).optional(),
                limit: z.int().min(1).max(50).optional(),
            }),
            output: z.strictObject({
                items: z
                    .array(
                        conversation
                            .pick({ id: true, title: true, revision: true, createdAt: true, updatedAt: true })
                            .extend({ ownerRef: text(512) }),
                    )
                    .max(50),
                nextCursor: text(24).nullable(),
            }),
            errors,
            bindings: binding("conversations/list"),
            docs: ["diagnostics.md"],
            authorize,
            execute: ({ services, input }) => available(services).conversations(input.instanceId, input),
        }),
        define({
            id: "conversations.get",
            description:
                "Read the exact private conversation and latest checkpoint for operator diagnosis. This never acknowledges or resumes a task.",
            access: "admin",
            behavior: { effect: "query", execution: "sync", sensitive: true },
            input: z.strictObject({ instanceId, conversationId: uuid, ownerRef: text(512) }),
            output: z.strictObject({ conversation, checkpointJson: text(2097152).nullable() }),
            errors,
            bindings: binding("conversations/get"),
            docs: ["diagnostics.md"],
            authorize,
            execute: ({ services, input }) =>
                available(services).conversation(input.instanceId, input.conversationId, input.ownerRef),
        }),
        define({
            id: "diagnostics.list",
            description:
                "Page captured evidence for one exact instance and conversation. Preserve the through watermark when building an export.",
            access: "admin",
            behavior: { effect: "query", execution: "sync", sensitive: true },
            input: pageInput.extend({ instanceId, ownerRef: text(512) }),
            output: page,
            errors,
            bindings: binding("diagnostics/list"),
            docs: ["diagnostics.md"],
            authorize,
            execute: ({ services, input }) => {
                const { instanceId, ...rest } = input;
                return available(services).list(instanceId, rest);
            },
        }),
        define({
            id: "diagnostics.read",
            description:
                "Read one bounded private evidence part under host operator authority. IDs grant no tenant access.",
            access: "admin",
            behavior: { effect: "query", execution: "sync", sensitive: true },
            input: partInput.extend({ instanceId, ownerRef: text(512) }),
            output: part,
            errors,
            bindings: binding("diagnostics/read"),
            docs: ["diagnostics.md"],
            authorize,
            execute: ({ services, input }) => {
                const { instanceId, ...rest } = input;
                return available(services).part(instanceId, rest);
            },
        }),
    ],
    mapError: (cause) => ({
        code: cause instanceof AgentError ? cause.code : "CORE_UNAVAILABLE",
        output: { message: "Agent diagnostics request could not be completed." },
    }),
});
