import { parseSourceRuntimeReport, SOURCE_RUNTIME_REPORT_PATH } from "@bernouy/ulvia-sources/runtime";
import type { RouteLease } from "../client/RouteLease";
import supported from "../../../../dist/generated/installations-source.json";
import { REQUEST_CONTEXT_HEADER, requestContext, encodeRequestContext } from "@bernouy/cms-gateway/protocol";

import { readBoundedControlResponse } from "../client/bounded";
async function controlJson(response: Response) {
    const bytes = await readBoundedControlResponse(response);
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

export function sourceTransport(endpoint: string, lease: Pick<RouteLease, "token">) {
    const base = new URL(endpoint);
    if (
        !["https:", "http:"].includes(base.protocol) ||
        base.username ||
        base.password ||
        base.pathname !== "/" ||
        base.hash ||
        base.search
    ) {
        throw new Error("Invalid Core origin");
    }
    const send = async (path: string, options: RequestInit, telemetry = false, resource?: Request) => {
        const url = new URL(path, base);
        if (
            url.origin !== base.origin ||
            !(url.pathname.startsWith("/.cms/") || url.pathname === SOURCE_RUNTIME_REPORT_PATH)
        ) {
            throw new Error("Source call escaped Core origin");
        }
        const headers = new Headers(options.headers);
        for (const name of [
            "host",
            "connection",
            "transfer-encoding",
            "content-length",
            "x-ulvia-edge-telemetry",
            REQUEST_CONTEXT_HEADER,
        ]) {
            headers.delete(name);
        }
        headers.set("accept-encoding", "identity");
        headers.set("x-ulvia-edge-lease", await lease.token());
        if (telemetry) {
            headers.set("x-ulvia-edge-telemetry", "1");
        }
        if (resource) {
            headers.set(REQUEST_CONTEXT_HEADER, encodeRequestContext(requestContext(resource, true)));
        }
        return fetch(url, { ...options, headers, redirect: "manual" });
    };
    return {
        async verify(instanceId: string) {
            const response = await send(SOURCE_RUNTIME_REPORT_PATH, { signal: AbortSignal.timeout(15000) });
            if (!response.ok) {
                await response.body?.cancel();
                throw new Error("Installations Source unavailable");
            }
            const report = parseSourceRuntimeReport(await controlJson(response));
            if (
                report.account.id !== instanceId ||
                report.source.sourceId !== supported.sourceId ||
                report.source.version !== supported.version ||
                report.source.digest !== supported.digest ||
                report.status !== "ready"
            ) {
                throw new Error("Unrecognized Installations Source");
            }
        },
        async forward(request: Request) {
            const url = new URL(request.url);
            return send(url.pathname + url.search, {
                method: request.method,
                headers: request.headers,
                body: request.body,
                signal: request.signal,
            });
        },
        async telemetry(path: string, input: unknown) {
            const response = await send(
                "/.cms/call/ulvia/" + path,
                {
                    method: "POST",
                    body: JSON.stringify(input),
                    headers: { "content-type": "application/json" },
                    signal: AbortSignal.timeout(10000),
                },
                true,
            );
            if (!response.ok) {
                await response.body?.cancel();
                throw new Error("Telemetry refused");
            }
            return controlJson(response);
        },
        async resource(request: Request, input: unknown, anonymous: boolean) {
            const headers = new Headers({ "content-type": "application/json" });
            for (const name of ["cookie", "authorization"]) {
                const value = request.headers.get(name);
                if (value && !anonymous) {
                    headers.set(name, value);
                }
            }
            return send(
                "/.cms/call/ulvia/cms.content/delivery/resolve-resource",
                { method: "QUERY", body: JSON.stringify(input), headers, signal: request.signal },
                false,
                request,
            );
        },
        async entry(signal?: AbortSignal) {
            const response = await send("/.cms/call/ulvia/cms.installations/initialization/entry", {
                signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
            });
            if (!response.ok) {
                await response.body?.cancel();
                throw new Error("Initialization status unavailable");
            }
            return controlJson(response);
        },
    };
}
