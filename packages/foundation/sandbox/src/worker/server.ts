import type { Socket } from "node:net";
import type { WorkspaceController } from "../workspaces/controller";
import { WorkspaceFault } from "../workspaces/state";
import { workerChannel } from "./channel";
import { dispatchWorkspace } from "./dispatch";
import { workspaceBridgeChannel } from "./bridge";
/** The composition root authenticates Unix peers or TLS certificates before any owner metadata is inspected. */
export function workspaceConnectionHandler(options: {
    controller: WorkspaceController;
    authenticate(socket: Socket): Promise<string>;
    maximumConnections: number;
    deadlineMilliseconds: number;
    describe?(): Record<string, unknown>;
}) {
    if (
        !Number.isSafeInteger(options.maximumConnections) ||
        options.maximumConnections < 1 ||
        options.maximumConnections > 64 ||
        !Number.isSafeInteger(options.deadlineMilliseconds) ||
        options.deadlineMilliseconds < 1000 ||
        options.deadlineMilliseconds > 300000
    ) {
        throw new Error("Invalid worker transport limits");
    }
    const sockets = new Set<Socket>();
    let draining = false;
    return {
        async accept(socket: Socket) {
            if (draining || sockets.size >= options.maximumConnections) {
                socket.destroy();
                return;
            }
            sockets.add(socket);
            const cancel = new AbortController();
            const disconnected = () => cancel.abort(new Error("Worker peer disconnected"));
            socket.once("close", disconnected);
            const channel = workerChannel(socket);
            const timer = setTimeout(() => {
                cancel.abort(new Error("Worker operation deadline exceeded"));
                channel.close();
            }, options.deadlineMilliseconds);
            socket.setTimeout(10000, () => channel.close());
            try {
                const principal = await options.authenticate(socket);
                if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(principal)) {
                    throw new Error("Unrecognized worker principal");
                }
                const request = await channel.next();
                if (
                    request.type !== "request" ||
                    typeof request.id !== "string" ||
                    !/^[a-f0-9-]{36}$/u.test(request.id) ||
                    Object.keys(request).length !== 6 ||
                    !["type", "version", "id", "action", "input", "target"].every((field) =>
                        Object.hasOwn(request, field),
                    ) ||
                    request.version !== 1
                ) {
                    throw new Error("Invalid worker request");
                }
                const descriptor = options.describe?.();
                if (descriptor?.workerId && request.action !== "status") {
                    const target = request.target;
                    if (
                        !target ||
                        typeof target !== "object" ||
                        Array.isArray(target) ||
                        Object.keys(target).length !== 3 ||
                        !("workerId" in target) ||
                        target.workerId !== descriptor.workerId ||
                        !("hostId" in target) ||
                        target.hostId !== descriptor.hostId ||
                        !("imageDigest" in target) ||
                        target.imageDigest !== options.controller.status().imageDigest
                    ) {
                        throw new Error("Worker target admission mismatch");
                    }
                }
                socket.setTimeout(0);
                try {
                    const value = await dispatchWorkspace(
                        options.controller,
                        principal,
                        request.action,
                        request.input,
                        workspaceBridgeChannel(channel, request.id, cancel.signal),
                        cancel.signal,
                        async () => {
                            cancel.signal.throwIfAborted();
                            await channel.send({ type: "dispatch", requestId: request.id });
                            const response = await channel.next();
                            if (
                                response.type !== "dispatch-result" ||
                                response.requestId !== request.id ||
                                Object.keys(response).length !== 3 ||
                                response.allowed !== true
                            ) {
                                throw new WorkspaceFault("INVALID_INPUT");
                            }
                            cancel.signal.throwIfAborted();
                        },
                    );
                    await channel.send({
                        type: "result",
                        requestId: request.id,
                        value: request.action === "status" ? { ...value, ...options.describe?.() } : value,
                        error: null,
                    });
                } catch (error) {
                    await channel.send({
                        type: "result",
                        requestId: request.id,
                        value: null,
                        error: error instanceof WorkspaceFault ? error.code : "CORE_UNAVAILABLE",
                    });
                }
            } catch {
                // Authentication, malformed frames and lost acknowledgements expose no host or tenant data.
            } finally {
                clearTimeout(timer);
                socket.off("close", disconnected);
                cancel.abort(new Error("Retired worker operation"));
                channel.close();
                sockets.delete(socket);
            }
        },
        drain() {
            draining = true;
        },
        get activeConnections() {
            return sockets.size;
        },
        abort() {
            draining = true;
            for (const socket of sockets) {
                socket.destroy();
            }
        },
    };
}
