import { workflowTrace } from "../workflows/trace";
import { documentationKey } from "./documentation";
import type { Session } from "./session";
import type { Mission } from "./missions";
import { pageContent } from "./missions";
import type { Trace } from "./score";

/** Native HTTP proxy with the same bounded per-trial observations and conflict injection. */
export function createBridge(session: Session, current: () => Mission | undefined, traces: Trace[]) {
    return {
        async proxy(incoming: Request) {
            if (traces.filter((trace) => trace.layer === "gateway").length >= 400) {
                throw new Error("Benchmark HTTP budget exceeded");
            }
            const url = new URL(incoming.url);
            const path = url.pathname;
            const headers = new Headers(incoming.headers);
            headers.delete("host");
            headers.delete("connection");
            const start = performance.now();
            const update = path.endsWith("/pages/update") ? await incoming.clone().json() : undefined;
            const response = await fetch(session.fixture.cmsUrl + path + url.search, {
                method: incoming.method,
                headers,
                body: ["GET", "HEAD"].includes(incoming.method) ? undefined : await incoming.arrayBuffer(),
            });
            const bytes = new Uint8Array(await response.arrayBuffer());
            const trace: Trace = {
                path,
                layer: "gateway",
                method: incoming.method,
                status: response.status,
                bytes: bytes.byteLength,
                durationMs: performance.now() - start,
            };
            if (path.endsWith("/client/capabilities")) {
                trace.signatureSearch = url.searchParams.get("includeInput") === "true";
                trace.describedCapability = url.searchParams.get("capabilityId") ?? undefined;
            }
            workflowTrace(trace, bytes);
            if (path.endsWith("/pages/get") && response.ok) {
                const page = JSON.parse(new TextDecoder().decode(bytes));
                trace.pageId = page.id;
                trace.pageRevision = page.revision;
            }
            if (update) {
                trace.pageId = update.id;
                trace.expectedRevision = update.expectedRevision;
            }
            if (path.endsWith("/documentation/get") && response.ok) {
                const guide = JSON.parse(new TextDecoder().decode(bytes));
                trace.documentationReference = documentationKey(guide.reference);
                trace.documentationTitle = guide.title;
                trace.documentationOffset = guide.offset;
                trace.documentationNextOffset = guide.nextOffset;
            }
            traces.push(trace);
            const mission = current();
            if (mission?.name === "conflict" && !mission.concurrent && path.endsWith("/pages/get") && response.ok) {
                const page = JSON.parse(new TextDecoder().decode(bytes));
                if (page.id === mission.pages[0]!.id) {
                    mission.concurrent = true;
                    await session.client.call("ulvia/cms.content", "pages.update", {
                        id: page.id,
                        expectedRevision: page.revision,
                        title: "Concurrent editor",
                        content: pageContent("Concurrent editor preserved"),
                    });
                }
            }
            return new Response(bytes.byteLength ? bytes : null, {
                status: response.status,
                headers: response.headers,
            });
        },
    };
}
