import { defineCapability } from "repository/application/installations/capabilities/policy/define";
import {
    listOperationsInputSchema,
    listOperationsOutputSchema,
} from "repository/application/installations/schemas/operations/list-operations";
import { capabilitiesDescribeErrors as errors } from "repository/application/installations/schemas/common/failures";
import { required } from "repository/application/installations/core/gateway/requirements";
export const listOperations = defineCapability({
    id: "list-operations",
    access: "admin",
    behavior: { effect: "query", execution: "sync", sensitive: true },
    bindings: [
        {
            id: "http",
            transport: "http",
            method: "QUERY",
            path: "/operations",
            input: { body: true },
            response: {
                successStatuses: [200],
                contentTypes: ["application/json"],
                errorStatuses: { CORE_UNAVAILABLE: 503 },
            },
        },
        {
            id: "mcp",
            transport: "mcp",
            tool: {
                name: "installations_list_operations",
                description:
                    "List this instance’s collection and contract upgrade operations. Find collection publication operations with Authoring list-publication-operations.",
            },
        },
    ],
    docs: ["overview.md"],
    input: listOperationsInputSchema,
    output: listOperationsOutputSchema,
    errors,
    execute: async ({ services, input, context }) => required(services.operations).list(context.siteId, input),
});
