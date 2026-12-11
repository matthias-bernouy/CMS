import { contractString } from "@bernouy/ulvia-sdk";
import { defineCapability } from "repository/application/installations/capabilities/policy/define";
import { actor, required } from "repository/application/installations/core/gateway/requirements";
import { uninstallationErrors, uninstallationInput, uninstallationOutput, uninstallationStatuses } from "./schemas";

const common = {
    access: "admin",
    docs: ["uninstallation.md"],
    behavior: { effect: "command", execution: "sync", idempotency: "natural", sensitive: true },
    errors: uninstallationErrors,
    output: uninstallationOutput,
} as const;
function bindings(path: string) {
    return [
        {
            id: "http",
            transport: "http",
            method: "POST",
            path,
            input: { body: true },
            response: {
                successStatuses: [200],
                contentTypes: ["application/json"],
                errorStatuses: uninstallationStatuses,
            },
        },
    ] as const;
}
function project(intent: {
    id: string;
    status: "prepared" | "applying" | "completed" | "cancelled";
    expectedRevision: number;
}) {
    return {
        operationId: intent.id,
        status: intent.status,
        revision: intent.expectedRevision + (intent.status === "completed" ? 1 : 0),
    };
}
export const uninstallCollection = defineCapability({
    ...common,
    id: "uninstall-collection",
    description: "Uninstall one unused collection without deleting user content or Repository releases.",
    input: uninstallationInput.extend({ collectionId: contractString({ minLength: 1, maxLength: 193 }) }),
    bindings: bindings("/uninstall-collection"),
    execute: async ({ input, context, services }) => {
        actor(context);
        return project(
            await required(services.collectionUpgrades.uninstall?.bind(services.collectionUpgrades))(
                context.siteId,
                input.collectionId,
                input.expectedRevision,
            ),
        );
    },
});
export const uninstallContract = defineCapability({
    ...common,
    id: "uninstall-contract",
    description:
        "Remove one unused contract selection, retaining the Provider installation and immutable contract release.",
    input: uninstallationInput.extend({ contractId: contractString({ minLength: 1, maxLength: 193 }) }),
    bindings: bindings("/uninstall-contract"),
    execute: async ({ input, context, services }) => {
        actor(context);
        return project(
            await required(services.gateway?.contractUpgrades).uninstall(
                context.siteId,
                input.contractId,
                input.expectedRevision,
            ),
        );
    },
});
