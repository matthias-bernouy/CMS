import { resourceNames } from "@bernouy/resource-quotas";
import type { ResourceLimits } from "@bernouy/resource-quotas";
import { resolve, join } from "node:path";
import { docker } from "../../agent-lab/runtime/infrastructure/deployment";
const root = process.env.ULVIA_APPLICATION_DIRECTORY ?? resolve(import.meta.dir, "../../../artifacts/agent-system");
const config = await Bun.file(join(root, "configuration.json")).json();
const ip = JSON.parse((await docker(["inspect", `${config.network}-mongo`])).stdout)[0].NetworkSettings.Networks[
    config.network
].IPAddress;
const limits = Object.fromEntries(resourceNames.map((name) => [name, null])) as ResourceLimits;
Object.assign(limits, {
    "sandbox.active": 4,
    "sandbox.vcpus": 8,
    "sandbox.memoryBytes": 5 * 1024 ** 3,
    "sandbox.diskBytes": 2 * 1024 ** 3,
    "sandbox.snapshotBytes": 4 * 1024 ** 3,
    "browser.active": 2,
    "browser.runningJobs": 2,
    "llm.active": 2,
});

const file = join(root, "allocation.json");
await Bun.write(
    file,
    JSON.stringify({
        format: "execution-allocation/v1",
        mongoUrl: `mongodb://${ip}:27017/${config.database}?retryWrites=false`,
        instanceId: config.instanceId,
        origin: config.origin,
        allocation: {
            revision: 1,
            enabled: true,
            limits,
            currency: "USD",
            maxReservations: 512,
            retainedPeriods: 2,
            period: "utc-calendar-month",
        },
    }),
);
const command = Bun.spawn(
    [
        process.execPath,
        "--no-macros",
        "run",
        "--cwd",
        resolve(import.meta.dir, "../../../packages/runtimes/ulvia-provider-server"),
        "allocate-execution",
        file,
    ],
    { stdout: "inherit", stderr: "inherit" },
);
if (await command.exited) {
    throw new Error("Explicit resource allocation failed");
}
