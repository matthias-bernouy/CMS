import { WorkspaceWorkerClient, connectWorkspaceWorker } from "@bernouy/sandbox/worker";
import { WorkspaceFault } from "@bernouy/sandbox/workspaces";
import { SandboxWorkspaceError } from "@bernouy/sandbox-service";
import type { WorkspacePoolWorkers, WorkspaceAllocation } from "@bernouy/sandbox-service";
import { z } from "@bernouy/ulvia-sdk";
import { readPrivateWorkspaceFile } from "./configuration";
import type { WorkspaceNode } from "./configuration";
import type { ExecutionBridge } from "../../agent/engines/ports";
const view = z.strictObject({
    id: z.uuid(),
    imageDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
    revision: z.int().min(1),
    incarnation: z.int().min(1),
    state: z.enum(["creating", "active", "suspending", "suspended", "resuming", "failed", "deleting", "deleted"]),
    createdAt: z.int().min(0),
    lastActivityAt: z.int().min(0),
    expiresAt: z.int().min(0),
    failure: z.string().max(256).nullable(),
    savedGeneration: z.int().min(0),
    snapshotBytes: z.int().min(0),
});
export async function workspaceTransport(
    nodes: WorkspaceNode[],
    bridge: (
        entry: WorkspaceAllocation,
        executionId: string,
        signal: AbortSignal,
    ) => Promise<{
        call: ExecutionBridge;
        signal: AbortSignal;
        authorize?: () => Promise<void>;
        uncertain?: () => boolean;
    }>,
): Promise<WorkspacePoolWorkers> {
    const clients = new Map<string, WorkspaceWorkerClient>();
    for (const node of nodes) {
        const target = node.endpoint;
        const endpoint =
            target.kind === "unix"
                ? target
                : {
                      kind: "tls" as const,
                      host: target.host,
                      port: target.port,
                      serverName: target.serverName,
                      ca: await (await readPrivateWorkspaceFile(target.caFile, 65536)).text(),
                      certificate: await (await readPrivateWorkspaceFile(target.certificateFile, 65536)).text(),
                      privateKey: await (await readPrivateWorkspaceFile(target.privateKeyFile, 65536)).text(),
                  };
        clients.set(
            node.id,
            new WorkspaceWorkerClient((signal) => connectWorkspaceWorker(endpoint, signal), {
                workerId: node.id,
                hostId: node.hostId,
                imageDigest: node.imageDigest,
            }),
        );
    }
    const client = (entry: WorkspaceAllocation) => {
        const node = nodes.find((n) => n.id === entry.nodeId);
        if (
            !node ||
            node.imageDigest !== entry.imageDigest ||
            Object.keys(node.resources).some(
                (key) =>
                    node.resources[key as keyof typeof node.resources] !==
                    entry.resources[key as keyof typeof entry.resources],
            )
        ) {
            throw new SandboxWorkspaceError(
                "RECOVERY_REQUIRED",
                "The workspace's pinned worker profile is unavailable",
            );
        }
        return clients.get(node.id)!;
    };
    const checked = async (entry: WorkspaceAllocation, promise: Promise<unknown>) => {
        try {
            const result = view.parse(await promise);
            if (result.id !== entry.id || result.imageDigest !== entry.imageDigest) {
                throw new Error("Worker workspace binding mismatch");
            }
            return result;
        } catch (error) {
            if (error instanceof WorkspaceFault) {
                throw new SandboxWorkspaceError(error.code);
            }
            throw error;
        }
    };
    const identity = (entry: WorkspaceAllocation) => ({ owner: entry.owner, id: entry.id });
    return {
        async select(signal) {
            const probes = await Promise.allSettled(
                nodes.map(async (node) => {
                    const status = await clients
                        .get(node.id)!
                        .status(AbortSignal.any([signal, AbortSignal.timeout(10000)]));
                    const resources = status.resources as WorkspaceNode["resources"];
                    if (
                        status.ready !== true ||
                        status.workerId !== node.id ||
                        status.hostId !== node.hostId ||
                        status.imageDigest !== node.imageDigest ||
                        !resources ||
                        Object.keys(node.resources).some(
                            (key) =>
                                resources[key as keyof typeof resources] !==
                                node.resources[key as keyof typeof resources],
                        ) ||
                        typeof status.active !== "number" ||
                        typeof status.maximumActive !== "number" ||
                        typeof status.retained !== "number" ||
                        typeof status.maximumWorkspaces !== "number" ||
                        status.active >= status.maximumActive ||
                        status.retained >= status.maximumWorkspaces ||
                        typeof status.records !== "number" ||
                        typeof status.maximumRecords !== "number" ||
                        status.records >= status.maximumRecords
                    ) {
                        throw new Error("Worker does not match admission or has no capacity");
                    }
                    return { nodeId: node.id, imageDigest: node.imageDigest, resources: node.resources };
                }),
            );
            signal.throwIfAborted();
            const selected = probes.find((p) => p.status === "fulfilled");
            if (selected?.status !== "fulfilled") {
                throw new SandboxWorkspaceError("CORE_UNAVAILABLE", "No admitted worker has confirmed capacity");
            }
            return selected.value;
        },
        create: (entry, signal) =>
            checked(entry, client(entry).createPinned(identity(entry), entry.imageDigest, signal)),
        cancelTransition: (entry, signal) =>
            checked(
                entry,
                client(entry).cancelTransition(
                    identity(entry),
                    entry.operation!.kind as "resume" | "recover",
                    entry.operation!.incarnation,
                    signal,
                ),
            ),
        cancelCreate: (entry, signal) => checked(entry, client(entry).cancelCreate(identity(entry), signal)),
        get: (entry, signal) => checked(entry, client(entry).get(identity(entry), signal)),
        sequence: async (entry, signal) =>
            z
                .strictObject({ incarnation: z.int().min(1), nextSequence: z.int().min(1) })
                .parse(await client(entry).sequence(identity(entry), signal)),
        suspend: (entry, signal) =>
            checked(entry, client(entry).suspend(identity(entry), entry.operation!.incarnation, signal)),
        resume: (entry, signal) =>
            checked(entry, client(entry).resume(identity(entry), entry.operation!.incarnation, signal)),
        recover: (entry, signal) =>
            checked(
                entry,
                client(entry).recover(identity(entry), entry.operation!.incarnation, entry.operation!.revision, signal),
            ),
        remove: (entry, signal) =>
            checked(
                entry,
                client(entry).remove(identity(entry), entry.operation!.incarnation, entry.operation!.revision, signal),
            ),
        async execute(entry, input, signal, beforeDispatch) {
            try {
                const current = await bridge(entry, input.executionId, signal);
                const admit = async () => {
                    await current.authorize?.();
                    await beforeDispatch();
                    signal.throwIfAborted();
                };
                const result = await client(entry).execute(
                    identity(entry),
                    input.expectedIncarnation,
                    input.executionId,
                    input.code,
                    async (method, args) => {
                        await admit();
                        return current.call(method, args);
                    },
                    AbortSignal.any([signal, current.signal]),
                    admit,
                    input.sequence,
                );
                if (current.uncertain?.()) {
                    throw new Error("A workspace Gateway command has an uncertain outcome");
                }
                return result;
            } catch (error) {
                if (error instanceof WorkspaceFault) {
                    throw new SandboxWorkspaceError(error.code);
                }
                throw error;
            }
        },
    };
}
