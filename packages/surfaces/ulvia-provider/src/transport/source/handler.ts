import { SOURCE_RUNTIME_REPORT_PATH } from "@bernouy/ulvia-sources/runtime";
import { retainResponseResource } from "@bernouy/http-runner";
import type { SourceHostOptions, SourceHostLease } from "./interfaces";
import { sourceHostResource } from "./resource";

/** Technical Source reports and ordinary native SDK dispatch; the host supplies all authentication. */
export function createSourceHostHandler(options: SourceHostOptions) {
    if (typeof options.authenticateInvocation !== "function" || typeof options.authenticateReport !== "function") {
        throw new TypeError("Native Source host requires explicit invocation and report authentication");
    }
    const invocation = options.authenticateInvocation.bind(options);
    const report = options.authenticateReport.bind(options);
    const reportFailure = options.logger?.error.bind(options.logger);
    return async (request: Request): Promise<Response> => {
        let release: (() => void) | undefined;
        let response: Response | undefined;
        const url = new URL(request.url);
        const reporting = url.pathname === SOURCE_RUNTIME_REPORT_PATH;
        if (reporting && url.search) {
            return failure(400);
        }
        if (reporting && !["GET", "HEAD"].includes(request.method)) {
            return new Response(null, { status: 405, headers: { allow: "GET, HEAD", "cache-control": "no-store" } });
        }
        try {
            request.signal.throwIfAborted();
            const lease = await (reporting ? report : invocation)(request);
            if (!lease) {
                return failure(401);
            }
            release = releaseOnce(lease);
            request.signal.throwIfAborted();
            const resource = sourceHostResource(lease.resource);
            response = reporting
                ? reportResponse(await resource.report(), request.method === "HEAD")
                : await resource.fetch(request);
            request.signal.throwIfAborted();
            return retainResponseResource(response, release, request.signal);
        } catch {
            if (response?.body && !response.body.locked) {
                void response.body.cancel().catch(() => undefined);
            }
            release?.();
            reportFailure?.("source.host.request.failed", { phase: reporting ? "report" : "invocation" });
            return failure(503);
        }
    };
}
function releaseOnce(lease: SourceHostLease) {
    const release = lease.release.bind(lease);
    let released = false;
    return () => {
        if (!released) {
            released = true;
            release();
        }
    };
}
function failure(status: number) {
    return new Response(null, { status, headers: { "cache-control": "no-store" } });
}
function reportResponse(report: unknown, head: boolean) {
    return new Response(head ? null : JSON.stringify(report), {
        status: 200,
        headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
}
