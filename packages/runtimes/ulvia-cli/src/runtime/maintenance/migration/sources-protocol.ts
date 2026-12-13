export interface SourceMaintenancePlan {
    readonly format: "ulvia-source-state-maintenance/v1";
    readonly digest: string;
    readonly checkpointId: string;
    readonly cluster: {
        readonly format: "ulvia-official-source-cluster-plan/v1";
        readonly digest: string;
        readonly instances: number;
        readonly installations: number;
    };
}
export function parseSourceMaintenancePlan(text: string): SourceMaintenancePlan {
    if (Buffer.byteLength(text) > 8192) {
        throw new Error("Native Source maintenance response exceeds its byte bound");
    }
    const row = JSON.parse(text) as SourceMaintenancePlan;
    if (
        !row ||
        Object.keys(row).sort().join(",") !== "checkpointId,cluster,digest,format" ||
        row.format !== "ulvia-source-state-maintenance/v1" ||
        typeof row.digest !== "string" ||
        !/^sha256:[a-f0-9]{64}$/u.test(row.digest) ||
        typeof row.checkpointId !== "string" ||
        !/^[a-f0-9-]{36}$/u.test(row.checkpointId) ||
        !row.cluster ||
        Object.keys(row.cluster).sort().join(",") !== "digest,format,installations,instances" ||
        row.cluster.format !== "ulvia-official-source-cluster-plan/v1" ||
        typeof row.cluster.digest !== "string" ||
        !/^sha256:[a-f0-9]{64}$/u.test(row.cluster.digest) ||
        !Number.isSafeInteger(row.cluster.instances) ||
        row.cluster.instances < 0 ||
        row.cluster.instances > 4096 ||
        !Number.isSafeInteger(row.cluster.installations) ||
        row.cluster.installations < 0 ||
        row.cluster.installations > row.cluster.instances * 128
    ) {
        throw new Error("Invalid native Source maintenance response");
    }
    return row;
}
