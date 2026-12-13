import { readBoundedControlResponse } from "../../hosting/client/bounded";
import {
    parseProviderRuntimeReportJson,
    type ProviderRuntimeReport,
} from "@bernouy/ulvia-sources/execution/installations";
import type { InstallationsProviderTransport } from "../InstallationsProviderTransport";

import supported from "../../../../dist/generated/supported.json";
export const INSTALLATIONS_CONTRACT = supported[0]!;
const SUPPORTED_CONTROL_CONTRACTS = supported;

export type InstallationsControlContract = Readonly<{ contractId: string; version: string; digest: string }>;
export function installationsControlContract(report: ProviderRuntimeReport): InstallationsControlContract {
    const selected = SUPPORTED_CONTROL_CONTRACTS.find((supported) =>
        report.implementations.some(
            (candidate) =>
                candidate.contractId === supported.contractId &&
                candidate.version === supported.version &&
                candidate.digest === supported.digest &&
                candidate.status === "ready",
        ),
    );
    if (selected) {
        return selected;
    }
    throw new Error("Installations Provider does not expose the required control contract");
}

/** Validates the stable public Provider report before the Edge accepts its control capabilities. */
export async function fetchInstallationsProviderReport(
    transport: InstallationsProviderTransport,
): Promise<ProviderRuntimeReport> {
    const response = await transport.request("/ulvia/report", {
        method: "GET",
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok || !response.body) {
        throw new Error(`Installations Provider report request failed (${response.status})`);
    }
    const report = parseProviderRuntimeReportJson(await readBoundedControlResponse(response));
    installationsControlContract(report);
    return report;
}
