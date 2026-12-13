import type { WorkspaceController } from "../workspaces/controller";
import type { WorkspaceBridge, WorkspaceIdentity } from "../interfaces/Workspace";
function exact(value: unknown, fields: string[]) {
    if (
        !value ||
        typeof value !== "object" ||
        Array.isArray(value) ||
        Object.keys(value).length !== fields.length ||
        fields.some((key) => !Object.hasOwn(value, key))
    ) {
        throw new Error("Invalid worker request fields");
    }
    return value as Record<string, unknown>;
}
function identity(value: unknown, principal: string): WorkspaceIdentity {
    const id = exact(value, ["owner", "id"]);
    if (
        typeof id.owner !== "string" ||
        !id.owner ||
        id.owner.length > 512 ||
        typeof id.id !== "string" ||
        !/^[a-f0-9-]{36}$/u.test(id.id)
    ) {
        throw new Error("Invalid worker owner identity");
    }
    return { owner: JSON.stringify([principal, id.owner]), id: id.id };
}
export async function dispatchWorkspace(
    controller: WorkspaceController,
    principal: string,
    action: unknown,
    input: unknown,
    bridge: WorkspaceBridge,
    signal: AbortSignal,
    beforeDispatch: () => Promise<void>,
) {
    if (action === "status") {
        exact(input, []);
        return controller.status();
    }
    if (action === "create-pinned") {
        const value = exact(input, ["identity", "imageDigest"]);
        if (value.imageDigest !== controller.status().imageDigest) {
            throw new Error("Worker image admission changed");
        }
        return controller.create(identity(value.identity, principal), signal);
    }
    if (action === "recover") {
        const value = exact(input, ["identity", "incarnation", "expectedRevision", "acknowledgeMemoryLoss"]);
        if (
            !Number.isSafeInteger(value.incarnation) ||
            (value.incarnation as number) < 1 ||
            !Number.isSafeInteger(value.expectedRevision) ||
            (value.expectedRevision as number) < 1 ||
            value.acknowledgeMemoryLoss !== true
        ) {
            throw new Error("Explicit current recovery acknowledgement required");
        }
        return controller.recover(
            identity(value.identity, principal),
            value.incarnation as number,
            value.expectedRevision as number,
            true,
            signal,
        );
    }
    if (action === "cancel-transition") {
        const value = exact(input, ["identity", "kind", "incarnation"]);
        if (
            (value.kind !== "resume" && value.kind !== "recover") ||
            !Number.isSafeInteger(value.incarnation) ||
            (value.incarnation as number) < 1
        ) {
            throw new Error("Invalid admission cancellation");
        }
        return controller.cancelTransition(
            identity(value.identity, principal),
            value.kind,
            value.incarnation as number,
        );
    }
    if (action === "list") {
        const value = exact(input, ["owner", "cursor", "limit"]);
        if (
            typeof value.owner !== "string" ||
            !value.owner ||
            value.owner.length > 512 ||
            !(value.cursor === null || typeof value.cursor === "string") ||
            typeof value.limit !== "number"
        ) {
            throw new Error("Invalid worker metadata page");
        }
        return controller.list(JSON.stringify([principal, value.owner]), value.cursor, value.limit);
    }
    if (action === "get" || action === "create" || action === "cancel-create" || action === "sequence") {
        const value = exact(input, ["identity"]),
            id = identity(value.identity, principal);
        return action === "sequence"
            ? controller.sequence(id)
            : action === "get"
              ? controller.inspect(id)
              : action === "cancel-create"
                ? controller.cancelCreate(id)
                : controller.create(id, signal);
    }
    if (
        action === "suspend" ||
        action === "resume" ||
        action === "remove" ||
        action === "execute" ||
        action === "execute-sequenced"
    ) {
        const value = exact(
            input,
            action === "execute-sequenced"
                ? ["identity", "incarnation", "executionId", "code", "sequence"]
                : action === "execute"
                  ? ["identity", "incarnation", "executionId", "code"]
                  : action === "remove"
                    ? ["identity", "incarnation", "expectedRevision"]
                    : ["identity", "incarnation"],
        );
        const id = identity(value.identity, principal);
        if (!Number.isSafeInteger(value.incarnation) || (value.incarnation as number) < 1) {
            throw new Error("Invalid worker incarnation");
        }
        const incarnation = value.incarnation as number;
        if (action === "execute" || action === "execute-sequenced") {
            if (typeof value.executionId !== "string" || typeof value.code !== "string") {
                throw new Error("Invalid worker execution");
            }
            if (
                action === "execute-sequenced" &&
                (!Number.isSafeInteger(value.sequence) || Number(value.sequence) < 1)
            ) {
                throw new Error("Invalid execution sequence");
            }
            return controller.execute(
                id,
                incarnation,
                value.executionId,
                value.code,
                bridge,
                signal,
                beforeDispatch,
                action === "execute-sequenced" ? Number(value.sequence) : undefined,
            );
        }
        if (action === "suspend") {
            return controller.suspend(id, incarnation, signal);
        }
        if (action === "resume") {
            return controller.resume(id, incarnation, signal);
        }
        if (!Number.isSafeInteger(value.expectedRevision) || (value.expectedRevision as number) < 1) {
            throw new Error("Invalid workspace deletion revision");
        }
        return controller.remove(id, incarnation, value.expectedRevision as number);
    }
    throw new Error("Unsupported worker operation");
}
