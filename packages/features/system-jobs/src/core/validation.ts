import type { Job } from "../interfaces/Jobs";
/** Persisted execution fields are authoritative; malformed records never enter recovery. */
export function validateJob(job: Job): void {
    const text = (value: unknown, max: number) => typeof value === "string" && value.length > 0 && value.length <= max;
    if (
        !job ||
        !text(job.id, 36) ||
        !/^[a-f0-9-]{36}$/iu.test(job.id) ||
        !text(job.owner, 512) ||
        !text(job.kind, 128) ||
        !Number.isSafeInteger(job.revision) ||
        job.revision < 1 ||
        !["queued", "running", "succeeded", "failed", "uncertain", "cancelled"].includes(job.state) ||
        [job.createdAt, job.updatedAt, job.deadlineAt].some(
            (value) => !text(value, 64) || !Number.isFinite(Date.parse(value)),
        ) ||
        !/^[a-f0-9]{64}$/u.test(job.inputDigest) ||
        !text(job.inputJson, 262144) ||
        !text(job.contextJson, 32768) ||
        (job.outputJson !== null && !text(job.outputJson, 262144)) ||
        (job.error !== null && (!job.error || !text(job.error.code, 128) || !text(job.error.message, 2048)))
    ) {
        throw new Error("Invalid persisted system job");
    }
    for (const encoded of [job.inputJson, job.contextJson, ...(job.outputJson === null ? [] : [job.outputJson])]) {
        JSON.parse(encoded);
    }
    if (job.state === "succeeded" && job.outputJson === null) {
        throw new Error("Missing completed system job output");
    }
}
