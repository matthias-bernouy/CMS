import { defineCapability } from "repository/application/installations/capabilities/policy/define";
import {
    sourceStatusInput,
    sourceInstallation,
    sourceReplaceInput,
    sourceSelections,
    sourceAdministrationErrors as errors,
    sourceAdministrationBinding as binding,
} from "repository/application/installations/schemas/common/source";
import { sourceAdministration } from "./policy";
const command = {
    access: "admin",
    behavior: { effect: "command", execution: "sync", sensitive: true, idempotency: "natural" },
    docs: ["sources.md"],
    errors,
} as const;
export const sourceInstallationsStatus = defineCapability({
    ...command,
    id: "sources.installations.set-status",
    description:
        "Change an exact Source installation status with revision CAS; core Sources require a reviewed system workflow.",
    input: sourceStatusInput,
    output: sourceInstallation,
    bindings: [binding("POST", "/sources/installations/set-status")],
    execute: ({ services, context, input }) => sourceAdministration(services).status(context, input),
});
export const sourceSelectionsReplace = defineCapability({
    ...command,
    id: "sources.selections.replace",
    description:
        "Review and atomically replace same-instance Source selections and denials against current exact approvals.",
    input: sourceReplaceInput,
    output: sourceSelections,
    bindings: [binding("POST", "/sources/selections/replace")],
    execute: ({ services, context, input }) => sourceAdministration(services).replace(context, input),
});
