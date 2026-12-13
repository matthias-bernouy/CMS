/** Exact retained releases only. New protocols must explicitly opt in to expanded authority. */
export function agentProtocol(version: string | undefined) {
    const diagnostics = version === "2.1.0" || version === "2.2.0" || version === "2.3.0";
    const durable = diagnostics || version === "2.0.0" || version === "2.0.1";
    const userRights = durable || version === "1.2.0";
    return { diagnostics, durable, userRights, workspace: userRights || version === "1.1.0" };
}
