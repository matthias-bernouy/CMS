import { unusedTestSubnets } from "../../../../tests/integration/instance/containers/networks";
import { command } from "../../../process";
type Run = (args: string[], allowFailure?: boolean) => Promise<{ exit: number; stdout: string }>;

/** A persistent lab must not consume the last large daemon default-pool block. */
export async function createLabNetwork(name: string, run: Run) {
    if (!/^ulvia-lab-[a-f0-9]{8}$/.test(name)) {
        throw new Error("Lab network identity refused");
    }
    const listed = (await run(["network", "ls", "--format", "{{.ID}}"])).stdout.trim().split("\n").filter(Boolean);
    if (listed.length > 1024 || listed.some((id) => !/^[a-f0-9]{12,64}$/.test(id))) {
        throw new Error("Network inventory budget exceeded");
    }
    const metadata = listed.length ? (await run(["network", "inspect", ...listed])).stdout : "[]";
    if (Buffer.byteLength(metadata) > 2 * 1024 * 1024) {
        throw new Error("Network metadata budget exceeded");
    }
    const networks = JSON.parse(metadata) as { IPAM?: { Config?: { Subnet?: string }[] } }[];
    if (networks.length !== listed.length) {
        throw new Error("Incomplete network inventory");
    }
    const occupied = networks.flatMap(
        (network) => network.IPAM?.Config?.flatMap((entry) => (entry.Subnet ? [entry.Subnet] : [])) ?? [],
    );
    const routeText = await command(["ip", "-j", "-4", "route", "show", "table", "all"], { capture: true });
    if (Buffer.byteLength(routeText) > 2 * 1024 * 1024) {
        throw new Error("Route inventory budget exceeded");
    }
    const routes = JSON.parse(routeText) as { dst: string }[];
    if (!Array.isArray(routes) || routes.length > 16384 || routes.some((route) => typeof route.dst !== "string")) {
        throw new Error("Invalid route inventory");
    }
    for (const subnet of unusedTestSubnets(
        occupied,
        routes.map((route) => route.dst),
    ).slice(0, 4)) {
        const created = await run(
            ["network", "create", "--label", `io.ulvia.test.network=${name}`, "--subnet", subnet, name],
            true,
        );
        if (created.exit === 0) {
            return;
        }
    }
    throw new Error("No uncontested lab subnet could be created");
}
