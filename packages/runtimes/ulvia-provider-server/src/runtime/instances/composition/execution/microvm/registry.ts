import type { SandboxExecutionBackend, Environment } from "@bernouy/sandbox-service";
import type { ResourceLifetime } from "../../../InstanceResourcePool";
import type { WorkspaceExecutionBridge } from "../agent/workspace";
import type { ExecutionBridge } from "../agent/engines/ports";
type Held<T> = { backend: T; started: boolean; release(): void; closing?: Promise<void> };
type State = {
    references: number;
    sandbox: Map<string, Held<SandboxExecutionBackend>>;
    bridges: Map<string, ExecutionBridge>;
    workspaceExecutions: Map<string, WorkspaceExecutionBridge>;
};
const key = (owner: string, env: Environment) => JSON.stringify([owner, env.id, env.epoch]);
/** Revisioned compositions share physical ownership, while each admitted resource keeps its creating stores alive. */
export class ExecutionMachines {
    private readonly instances = new Map<string, State>();
    attach(instanceId: string, lifetime: ResourceLifetime, backends: { sandbox(): SandboxExecutionBackend }) {
        let state = this.instances.get(instanceId);
        if (!state) {
            state = {
                references: 0,
                sandbox: new Map(),
                bridges: new Map(),
                workspaceExecutions: new Map(),
            };
            this.instances.set(instanceId, state);
        }
        const owned = state;
        owned.references++;
        let released = false;
        const close = async <T>(map: Map<string, Held<T>>, id: string, action: (backend: T) => Promise<void>) => {
            const item = map.get(id);
            if (!item) {
                throw new Error("Compute owner is unavailable; termination is unconfirmed");
            }
            if (item.closing) {
                return item.closing;
            }
            item.closing = (async () => {
                await action(item.backend);
                map.delete(id);
                item.release();
            })().finally(() => {
                item.closing = undefined;
            });
            return item.closing;
        };
        const create = async <T>(
            map: Map<string, Held<T>>,
            id: string,
            backend: T,
            action: () => Promise<void>,
            cleanup: () => Promise<void>,
        ) => {
            if (map.has(id)) {
                throw new Error("Compute creation is already admitted");
            }
            const item = { backend, started: false, release: lifetime.retain() };
            map.set(id, item);
            try {
                await action();
            } catch (error) {
                if (!item.started) {
                    map.delete(id);
                    item.release();
                } else {
                    await cleanup().catch(() => {});
                }
                throw error;
            }
        };
        const available = <T>(map: Map<string, Held<T>>, id: string) => {
            const item = map.get(id);
            if (!item || item.closing) {
                throw new Error("Compute owner is unavailable or retiring");
            }
            return item.backend;
        };
        const sandbox: SandboxExecutionBackend = {
            create: (owner, env, signal) =>
                create(
                    owned.sandbox,
                    key(owner, env),
                    backends.sandbox(),
                    () => backends.sandbox().create(owner, env, signal),
                    () => sandbox.close(owner, env, AbortSignal.timeout(10000)),
                ),
            execute: async (owner, env, ...args) =>
                available(owned.sandbox, key(owner, env)).execute(owner, env, ...args),
            close: (owner, env, signal) =>
                close(owned.sandbox, key(owner, env), (backend) => backend.close(owner, env, signal)),
        };
        return {
            sandbox,
            bridges: owned.bridges,
            workspaceExecutions: owned.workspaceExecutions,
            sandboxStarted(owner: string, env: Environment) {
                owned.sandbox.get(key(owner, env))!.started = true;
            },
            /** Only after both physical stop and quota settlement succeeded during forced shutdown. */
            retired() {
                for (const [id, item] of owned.sandbox) {
                    if (item.backend === backends.sandbox()) {
                        owned.sandbox.delete(id);
                        item.release();
                    }
                }
            },
            release: () => {
                if (released) {
                    return;
                }
                released = true;
                owned.references--;
                if (
                    !owned.references &&
                    !owned.sandbox.size &&
                    !owned.bridges.size &&
                    !owned.workspaceExecutions.size
                ) {
                    this.instances.delete(instanceId);
                }
            },
        };
    }
}
