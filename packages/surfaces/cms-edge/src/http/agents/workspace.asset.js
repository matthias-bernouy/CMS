/** Private workspace controls use the ordinary selected Agent capabilities. */
export function workspacePanel({ call, callBase, error, current, updated }) {
    const panel = document.querySelector("#workspace"),
        status = document.querySelector("#workspace-status");
    const suspend = document.querySelector("#workspace-suspend"),
        remove = document.querySelector("#workspace-delete");
    const recover = document.querySelector("#workspace-recover");
    let supported,
        metadata,
        operation,
        generation = 0,
        pending = false,
        reading = false;
    const disable = () => {
        const active = pending || reading || current().busy || current().conversation?.runs.at(-1)?.state === "running";
        suspend.disabled = active || (operation ? operation.action !== "suspend" : metadata?.state !== "active");
        remove.disabled =
            active || !metadata || metadata.state === "deleted" || (operation && operation.action !== "delete");
        recover.hidden = metadata?.state !== "failed";
        recover.disabled = active || metadata?.state !== "failed" || (operation && operation.action !== "recover");
    };
    const refresh = async () => {
        const id = current().conversation?.id,
            request = ++generation;
        reading = true;
        metadata = undefined;
        operation = undefined;
        document.querySelector("#workspace-saved").textContent = "—";
        document.querySelector("#workspace-generation").textContent = "—";
        status.textContent = "Loading workspace…";
        disable();
        try {
            panel.hidden = !id;
            if (!id) {
                status.textContent = "";
                return;
            }
            if (supported === undefined) {
                const url = new URL("../client/capabilities", new URL(callBase, location.origin));
                url.search = new URLSearchParams({
                    contractId: "ulvia/agents",
                    capabilityId: "workspaces.get",
                    limit: "1",
                });
                const response = await fetch(url, { credentials: "same-origin" });
                if (!response.ok) {
                    throw new Error("Workspace capability discovery failed");
                }
                supported = (await response.json()).items?.some(
                    (item) => item.contractId === "ulvia/agents" && item.id === "workspaces.get",
                );
                if (request !== generation || current().conversation?.id !== id) {
                    return;
                }
            }
            if (!supported) {
                panel.hidden = true;
                return;
            }
            const result = await call("workspaces.get", { conversationId: id }, true);
            if (request !== generation || current().conversation?.id !== id) {
                return;
            }
            metadata = result.workspace;
            operation = result.operation;
            const conversation = current().conversation;
            if (conversation?.id === id && result.conversationRevision > conversation.revision) {
                conversation.revision = result.conversationRevision;
            }
            status.textContent = !result.available
                ? "Persistent workspaces are not allocated to this instance."
                : !metadata
                  ? "No workspace yet. It will be created on the first code execution."
                  : metadata.state === "deleted"
                    ? "Workspace deleted. Start a new conversation for a new workspace."
                    : `${metadata.state} · saved generation ${metadata.savedGeneration} · ${Math.ceil(metadata.snapshotBytes / 1024 ** 2)} MiB saved · ${metadata.expiresAt === 0 ? "kept until deleted" : `expires ${new Date(metadata.expiresAt).toLocaleString()}`}${metadata.failure ? " · requires inspection" : ""}`;
            document.querySelector("#workspace-saved").textContent = metadata
                ? `${(metadata.snapshotBytes / 1024 ** 2).toFixed(1)} MiB`
                : "—";
            document.querySelector("#workspace-generation").textContent = metadata
                ? String(metadata.savedGeneration)
                : "—";
            if (operation) {
                status.textContent += ` · ${operation.action} requires reconciliation; inspect or retry that same operation`;
            }
            disable();
        } catch (reason) {
            if (request === generation && current().conversation?.id === id) {
                status.textContent = "Workspace state is unavailable. Inspect it again before relying on saved state.";
            }
            throw reason;
        } finally {
            if (request === generation) {
                reading = false;
                disable();
                updated();
            }
        }
    };
    const action = async (name) => {
        const conversationId = current().conversation?.id,
            workspace = metadata;
        if (!conversationId || !workspace || pending) {
            return;
        }
        if (
            name === "delete" &&
            !confirm(
                "Permanently delete this workspace and its files? The conversation and CMS changes remain. A new workspace will require a new conversation.",
            )
        ) {
            return;
        }
        if (
            name === "recover" &&
            !confirm(
                "Recover from the latest retained disk? JavaScript variables and running processes will be lost. Uncertain CMS actions will remain uncertain and will not be repeated.",
            )
        ) {
            return;
        }
        pending = true;
        disable();
        updated();
        try {
            await call(`workspaces.${name}`, {
                conversationId,
                expectedIncarnation: operation?.expectedIncarnation ?? workspace.incarnation,
                ...(name === "delete" || name === "recover"
                    ? { expectedRevision: operation?.expectedRevision ?? workspace.revision }
                    : {}),
                ...(name === "recover" ? { acknowledgeMemoryLoss: true } : {}),
            });
            await refresh();
        } catch (reason) {
            error(reason);
        } finally {
            (pending = false), (reading = false);
            disable();
            updated();
        }
    };
    suspend.onclick = () => action("suspend");
    remove.onclick = () => action("delete");
    recover.onclick = () => action("recover");
    setInterval(() => {
        if (
            !document.hidden &&
            !pending &&
            !reading &&
            !current().busy &&
            current().conversation &&
            current().conversation.runs.at(-1)?.state !== "running"
        ) {
            void refresh().catch(error);
        }
    }, 15000);
    return { refresh, disable, locked: () => pending || reading || !!operation };
}
