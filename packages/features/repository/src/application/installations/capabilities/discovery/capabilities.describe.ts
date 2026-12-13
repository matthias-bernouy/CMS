import { defineCapability } from "repository/application/installations/capabilities/policy/define";
import {
    capabilitiesDescribeInputSchema,
    capabilitiesDescribeOutputSchema,
} from "repository/application/installations/schemas/discovery/capabilities.describe";
import { capabilitiesDescribeErrors as errors } from "repository/application/installations/schemas/common/failures";
import { describeCapabilities } from "repository/application/installations/core/discovery";
import { InstallationError } from "repository/application/installations/core/errors";
export const capabilitiesDescribe = defineCapability({
    id: "capabilities.describe",
    description:
        "Read the selected public capability access metadata for one contract, without Provider origins, credentials or business data.",
    access: "admin",
    behavior: { effect: "query", execution: "sync", sensitive: false },
    bindings: [
        {
            id: "http",
            transport: "http",
            method: "QUERY",
            path: "/capabilities/describe",
            input: { body: true },
            response: {
                successStatuses: [200],
                contentTypes: ["application/json"],
                errorStatuses: { CORE_UNAVAILABLE: 503 },
            },
        },
    ],
    docs: ["overview.md"],
    input: capabilitiesDescribeInputSchema,
    output: capabilitiesDescribeOutputSchema,
    errors,
    execute: async ({ services, input, context }) => {
        if (context.sourceInvocation) {
            if (!services.sourceCapabilities) {
                throw new InstallationError("CORE_UNAVAILABLE");
            }
            return services.sourceCapabilities.describe(input.contractId);
        }
        return describeCapabilities(services.gateway, input.contractId);
    },
});
