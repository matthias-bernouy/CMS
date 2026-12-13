import { z } from "@bernouy/ulvia-sdk";
import { defineCapability } from "repository/application/installations/capabilities/policy/define";
import {
    sourcePageInput,
    sourcePage,
    sourceInstallationIdentity,
    sourceGet,
    sourceSelections,
    sourceAdministrationErrors as errors,
    sourceAdministrationBinding as binding,
} from "repository/application/installations/schemas/common/source";
import { sourceAdministration } from "./policy";
const query = {
    access: "admin",
    behavior: { effect: "query", execution: "sync", sensitive: true },
    docs: ["sources.md"],
    errors,
} as const;
export const sourceInstallationsList = defineCapability({
    ...query,
    id: "sources.installations.list",
    description:
        "Read one bounded page of Source installation metadata, without configurations, credentials or implicit readiness grants.",
    input: sourcePageInput,
    output: sourcePage,
    bindings: [binding("QUERY", "/sources/installations/list")],
    execute: ({ services, context, input }) => sourceAdministration(services).list(context, input),
});
export const sourceInstallationsGet = defineCapability({
    ...query,
    id: "sources.installations.get",
    description:
        "Read one exact same-instance Source installation, without credential references or private configuration.",
    input: sourceInstallationIdentity,
    output: sourceGet,
    bindings: [binding("QUERY", "/sources/installations/get")],
    execute: ({ services, context, input }) => sourceAdministration(services).get(context, input),
});
export const sourceSelectionsGet = defineCapability({
    ...query,
    id: "sources.selections.get",
    description: "Read the current exact Source selections and capability denial policy for this instance.",
    input: z.strictObject({}),
    output: sourceSelections,
    bindings: [{ ...binding("QUERY", "/sources/selections/get"), method: "GET", input: {} }],
    execute: ({ services, context }) => sourceAdministration(services).selections(context),
});
