import { createPublicProxy } from "@bernouy/network-egress";
import type { WorkspaceNetwork } from "@bernouy/sandbox/workspaces";
import type { WorkerConfiguration } from "../configuration";
import { join } from "node:path";
import { networkInterfaces } from "node:os";
/** No guest NIC exists. All public traffic reaches this host-owned, per-VM endpoint. */
export function workspaceNetwork(config: WorkerConfiguration, assertHeld: () => void): WorkspaceNetwork | undefined {
    if (config.machine.egress === "disabled") {
        return undefined;
    }
    return {
        async open(controlDirectory) {
            let retired = false;
            const proxy = await createPublicProxy({
                socketPath: join(controlDirectory, "vsock.sock_10002"),
                maximumConnections: 32,
                connectionRate: { perSecond: 32, burst: 64 },
                maximumRequests: null,
                maximumBytes: null,
                connectionSeconds: 120,
                hosts: null,
                deniedAddresses: Object.values(networkInterfaces()).flatMap(
                    (entries) => entries?.map((entry) => entry.address) ?? [],
                ),
                authorize: async () => {
                    assertHeld();
                    if (retired) {
                        throw new Error("Workspace egress generation retired");
                    }
                },
            });
            return {
                async close() {
                    retired = true;
                    await proxy.close();
                },
            };
        },
    };
}
