import { resolve } from "node:path";
import { missionNames, coreMissionNames } from "../fixture/missions";
import type { MissionName } from "../fixture/missions";
import type { Variant } from "./types";

/** Validate resource and model settings before starting a fixture or a paid model call. */
export function readPlan(args: readonly string[]) {
    const option = (name: string) =>
        args
            .find((value) => value.startsWith(`--${name}=`))
            ?.split("=")
            .slice(1)
            .join("=");
    const output = resolve(
        option("output") ?? `artifacts/client-agent/runs/${new Date().toISOString().replaceAll(":", "-")}`,
    );
    const sdkPackage = option("sdk-package") ? resolve(option("sdk-package")!) : undefined;
    const model = option("model") ?? "gpt-6-sol";
    const reasoning = option("reasoning") ?? "high";
    const records = option("records") === undefined ? undefined : Number(option("records"));
    const batchSize = option("batch-size") === undefined ? undefined : Number(option("batch-size"));
    const commandLimit = Number(option("command-limit") ?? "60");
    const repetitions = Number(option("repetitions") ?? "3");
    const missions = (option("missions")?.split(",") ?? [...coreMissionNames]) as MissionName[];
    const variants = (option("variants")?.split(",") ?? ["mcp", "mcp-code", "sdk"]) as Variant[];
    if (
        !/^[a-z0-9.-]{1,80}$/u.test(model) ||
        !["low", "medium", "high", "xhigh"].includes(reasoning) ||
        (records !== undefined &&
            (!Number.isSafeInteger(records) ||
                records < 1 ||
                records > 1000 ||
                missions.some(
                    (name) => !["pagination", "aggregate", "bulk"].includes(name) || (name === "bulk" && records > 100),
                ))) ||
        (batchSize !== undefined &&
            (!Number.isSafeInteger(batchSize) ||
                batchSize < 1 ||
                batchSize > 100 ||
                missions.some((name) => !["pagination", "aggregate"].includes(name)))) ||
        !Number.isSafeInteger(commandLimit) ||
        commandLimit < 1 ||
        commandLimit > 350 ||
        !Number.isSafeInteger(repetitions) ||
        repetitions < 1 ||
        repetitions > 3 ||
        missions.some((name) => !missionNames.includes(name)) ||
        variants.some((name) => !["mcp", "mcp-code", "sdk"].includes(name))
    ) {
        throw new Error("Invalid benchmark plan");
    }
    return { output, sdkPackage, model, reasoning, repetitions, records, batchSize, missions, variants, commandLimit };
}
