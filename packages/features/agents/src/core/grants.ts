import type { AgentTaskGrant } from "../interfaces/Agents";
import { taskGrants } from "../schemas/grants";
/** Grants come from the verified task caller, never from model output or website content. */
export function validateTaskGrants(value: unknown): AgentTaskGrant[] {
    const grants = taskGrants.parse(value);
    for (const grant of grants) {
        const equals = JSON.parse(grant.inputEqualsJson);
        if (
            grant.contractId.includes("*") ||
            grant.capabilityId.includes("*") ||
            !equals ||
            typeof equals !== "object" ||
            Array.isArray(equals) ||
            new Set(grant.allowedInputKeys).size !== grant.allowedInputKeys.length ||
            Object.entries(equals).some(
                ([key, value]) =>
                    !grant.allowedInputKeys.includes(key) ||
                    (value !== null && !["string", "number", "boolean"].includes(typeof value)),
            )
        ) {
            throw new Error("Invalid task authorization constraints");
        }
    }
    return grants;
}
export function taskAllows(
    grants: AgentTaskGrant[],
    contractId: string,
    capabilityId: string,
    input: Record<string, unknown>,
) {
    return grants.some(
        (grant) =>
            grant.contractId === contractId &&
            grant.capabilityId === capabilityId &&
            Object.keys(input).every((key) => grant.allowedInputKeys.includes(key)) &&
            Object.entries(JSON.parse(grant.inputEqualsJson)).every(
                ([key, value]) => Object.hasOwn(input, key) && input[key] === value,
            ),
    );
}
