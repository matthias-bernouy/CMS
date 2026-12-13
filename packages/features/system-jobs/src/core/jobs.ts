import { SystemJobError } from "./errors";
import { executeSystemJob } from "./worker";
import { createHash } from "node:crypto";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import type { Job, JobOptions, JobSummary } from "../interfaces/Jobs";
export { SystemJobError } from "./errors";
export function summary(job: Job): JobSummary {
    const { owner: _owner, inputJson: _input, inputDigest: _digest, contextJson: _context, ...result } = job;
    return result;
}
export function retainedContext(context: ProviderCapabilityInvocationContext): string {
    const {
        http: _http,
        signal: _signal,
        actorCredential: _credential,
        binaryBody: _body,
        requestContext: _request,
        delegation: _delegation,
        sourceInvocation,
        ...retained
    } = context;
    if (sourceInvocation) {
        const { delegation: _ticket, ...witness } = sourceInvocation;
        return JSON.stringify({ ...retained, sourceInvocation: witness });
    }
    return JSON.stringify(retained);
}
export class SystemJobs {
    private active = false;
    private stopped = false;
    private readonly abort = new AbortController();
    constructor(private readonly options: JobOptions) {
        if (
            !/^[a-z][a-z.-]{0,100}$/u.test(options.kind) ||
            !Number.isSafeInteger(options.maximumSeconds) ||
            options.maximumSeconds < 1 ||
            options.maximumSeconds > 1800
        ) {
            throw new SystemJobError("INVALID_INPUT");
        }
    }
    async start(
        context: ProviderCapabilityInvocationContext,
        input: unknown,
        resourceId?: string,
    ): Promise<JobSummary> {
        const owner = await this.options.authority.owner(context);
        if (!context.idempotencyKey || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(context.idempotencyKey)) {
            throw new SystemJobError("INVALID_INPUT");
        }
        const inputJson = JSON.stringify(input);
        if (!inputJson || Buffer.byteLength(inputJson) > 256 * 1024) {
            throw new SystemJobError("INVALID_INPUT");
        }
        const key = createHash("sha256")
            .update(JSON.stringify([owner, this.options.kind, context.idempotencyKey]))
            .digest("hex");
        const id =
            resourceId ??
            `${key.slice(0, 8)}-${key.slice(8, 12)}-8${key.slice(13, 16)}-a${key.slice(17, 20)}-${key.slice(20, 32)}`;
        const inputDigest = createHash("sha256").update(inputJson).digest("hex");
        const previous = await this.options.store.get(owner, id);
        await this.options.authority.current(context);
        if (previous) {
            if (previous.kind !== this.options.kind || previous.inputDigest !== inputDigest) {
                throw new SystemJobError("IDEMPOTENCY_CONFLICT");
            }
            return summary(previous);
        }
        const now = this.options.now();
        const job: Job = {
            id,
            owner,
            kind: this.options.kind,
            revision: 1,
            state: "queued",
            createdAt: new Date(now).toISOString(),
            updatedAt: new Date(now).toISOString(),
            deadlineAt: new Date(now + this.options.maximumSeconds * 1000).toISOString(),
            inputDigest,
            inputJson,
            contextJson: retainedContext(context),
            outputJson: null,
            error: null,
        };
        await this.options.authority.current(context);
        await this.options.admit?.(structuredClone(job));
        if (!(await this.options.store.insert(job))) {
            const winner = await this.options.store.get(owner, id);
            await this.options.authority.current(context);
            if (!winner) {
                throw new SystemJobError("CORE_UNAVAILABLE");
            }
            if (winner.kind !== this.options.kind || winner.inputDigest !== inputDigest) {
                throw new SystemJobError("IDEMPOTENCY_CONFLICT");
            }
            return summary(winner);
        }
        return summary(job);
    }
    async get(context: ProviderCapabilityInvocationContext, id: string): Promise<JobSummary> {
        const owner = await this.options.authority.owner(context);
        const job = await this.options.store.get(owner, id);
        await this.options.authority.current(context);
        if (!job || job.kind !== this.options.kind) {
            throw new SystemJobError("NOT_FOUND");
        }
        return summary(job);
    }
    async runOne(): Promise<boolean> {
        if (this.active || this.stopped) {
            return false;
        }
        this.active = true;
        let release: (() => void) | undefined;
        try {
            const job = await this.options.store.next(this.options.kind);
            if (!job) {
                return false;
            }
            release = this.options.retain?.();
            return await executeSystemJob(this.options, job, this.abort);
        } finally {
            release?.();
            this.active = false;
        }
    }
    async recover(): Promise<void> {
        for (const job of await this.options.store.interrupted(
            this.options.kind,
            new Date(this.options.now()).toISOString(),
            50,
        )) {
            const revision = job.revision;
            job.revision++;
            job.state = "uncertain";
            job.error = {
                code: "OUTCOME_UNCERTAIN",
                message: "The previous worker was interrupted. No action was replayed.",
            };
            await this.options.store.replace(job, revision);
        }
    }
    stop() {
        this.stopped = true;
        this.abort.abort();
    }
}
