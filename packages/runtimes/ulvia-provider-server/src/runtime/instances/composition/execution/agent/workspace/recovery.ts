type RecoveryPorts = {
    invoke(contract: string, capability: string, input: unknown): Promise<Record<string, unknown>>;
    authorize(): Promise<void>;
    event?(type: string, text: string): Promise<void>;
};
/** Stop confirmation and exact owner/incarnation checks remain inside the Sandbox recovery capability. */
export async function recoverConversationWorkspace(
    options: RecoveryPorts,
    id: string,
    previous: Record<string, unknown>,
) {
    await options.authorize();
    await options.event?.("workspace.recovery.started", JSON.stringify({ workspaceId: id, failure: previous.failure }));
    let workspace: Record<string, unknown>;
    try {
        workspace = await options.invoke("ulvia/sandbox", "workspaces.recover", {
            workspaceId: id,
            expectedIncarnation: previous.incarnation,
            expectedRevision: previous.revision,
            acknowledgeMemoryLoss: true,
        });
    } catch (error) {
        // A lost response is inspected, never retried. Another recovery must not discard fresh memory.
        workspace = await options.invoke("ulvia/sandbox", "workspaces.get", { workspaceId: id });
        if (workspace.state !== "active" || Number(workspace.incarnation) <= Number(previous.incarnation)) {
            throw error;
        }
    }
    await options.authorize();
    if (workspace.state !== "active") {
        throw new Error("Workspace recovery did not produce active compute");
    }
    const receipt = {
        workspaceId: id,
        incarnation: workspace.incarnation,
        memoryLost: true,
        codeSubmitted: false,
        guidance:
            "Workspace files were recovered from the latest retained disk. JavaScript globals and child processes were lost. Read /workspace working notes and inspect CMS resources before continuing. This proposal and all previous executions were not replayed.",
    };
    await options.event?.("workspace.recovered", JSON.stringify(receipt));
    return { workspace, result: { output: JSON.stringify(receipt), error: null } };
}
