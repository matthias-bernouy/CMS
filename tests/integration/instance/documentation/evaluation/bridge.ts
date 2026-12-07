import { appendFile } from "node:fs/promises";
import { join } from "node:path";
import type { Connection } from "../scenarios/client";

export type EvaluationLane = "collection" | "revision" | "upload" | "clarification" | "observer";
export type EvaluationEvent = Record<string, unknown> & { lane: string; command: string };

export function evaluationBridge(
    connection: Connection,
    cmsUrl: string,
    root: string,
    pageId: string,
    options: { loseCompletionResponse?: boolean } = {},
) {
    const events: EvaluationEvent[] = [];
    const counts = new Map<string, number>();
    let interrupted = false;
    let completionResponseLost = false;
    const scopedUrl = (value: string) => {
        const url = new URL(value, cmsUrl);
        if (url.origin !== cmsUrl) {
            throw new Error("Only the isolated evaluation Edge is accessible");
        }
        return url;
    };
    return {
        events,
        async execute(lane: EvaluationLane, command: string, input: Record<string, any>) {
            if (!["collection", "revision", "upload", "clarification", "observer"].includes(lane)) {
                throw new Error("Unknown evaluation lane");
            }
            const count = (counts.get(lane) ?? 0) + 1;
            counts.set(lane, count);
            if (count > 60) {
                throw new Error("The 60-command evaluation budget is exhausted");
            }
            const event: EvaluationEvent = { lane, command, number: count };
            const started = performance.now();
            try {
                if (command === "catalogue") {
                    return connection.capabilities.map(({ contractId, id, description }) => ({
                        contractId,
                        capabilityId: id,
                        description,
                    }));
                }
                if (command === "describe") {
                    return connection.client.describe(input.contractId, input.capabilityId);
                }
                if (command === "call") {
                    const args = input.input ?? {};
                    event.capability = input.capabilityId;
                    event.contract = input.contractId;
                    event.query = args.query;
                    event.reference = args.reference;
                    const result = await connection.attempt(input.contractId, input.capabilityId, args, {
                        idempotencyKey: input.idempotencyKey,
                    });
                    event.isError = result.kind === "refusal";
                    event.errorCode = result.kind === "refusal" ? result.error.code : undefined;
                    event.valid = result.kind === "success" ? result.output?.valid : undefined;
                    event.mode = result.kind === "success" ? result.output?.mode : undefined;
                    if (
                        options.loseCompletionResponse &&
                        lane === "upload" &&
                        event.capability === "workspace.upload.complete" &&
                        result.kind === "success" &&
                        !completionResponseLost
                    ) {
                        completionResponseLost = true;
                        event.responseSuppressed = true;
                        throw new Error("The tool response was lost after dispatch");
                    }
                    if (
                        lane === "revision" &&
                        !interrupted &&
                        result.kind === "success" &&
                        event.capability === "pages.get" &&
                        args?.id === pageId
                    ) {
                        interrupted = true;
                        await connection.call("ulvia/cms.content", "pages.update", {
                            id: pageId,
                            expectedRevision: result.output.revision,
                            title: "Colleague revision",
                            content:
                                '<div cms-bloc="ulvia-dtest--smoke-kit--card"><h1 slot="content">Colleague reviewed heading</h1></div>',
                        });
                        event.concurrentEditInjected = true;
                    }
                    return result;
                }
                if (command === "http") {
                    if (!["GET", "PUT"].includes(input.method)) {
                        throw new Error("Only GET and PUT are available");
                    }
                    const url = scopedUrl(input.url);
                    const headers = new Headers(input.headers);
                    headers.set("Authorization", `Bearer ${connection.token}`);
                    const response = await fetch(url, {
                        method: input.method,
                        headers,
                        redirect: "error",
                        ...(input.method === "PUT" ? { body: input.body ?? "" } : {}),
                        signal: AbortSignal.timeout(30_000),
                    });
                    event.status = response.status;
                    return {
                        status: response.status,
                        headers: Object.fromEntries(response.headers),
                        body: await response.text(),
                    };
                }
                if (command === "browse") {
                    const url = scopedUrl(input.url);
                    const width = input.width ?? 1280;
                    if (!Number.isInteger(width) || width < 320 || width > 1920) {
                        throw new Error("Viewport width must be between 320 and 1920");
                    }
                    const page = await connection.browser.newPage({ viewport: { width, height: 900 } });
                    try {
                        await page.route("**/*", (route) =>
                            new URL(route.request().url()).origin === cmsUrl ? route.continue() : route.abort(),
                        );
                        const response = await page.goto(url.href);
                        const screenshot = join(root, `${lane}-${count}.png`);
                        await page.screenshot({ path: screenshot, fullPage: true });
                        event.status = response?.status();
                        event.width = width;
                        return {
                            status: response?.status(),
                            title: await page.title(),
                            screenshot,
                            headings: await page.locator("h1,h2,h3").allTextContents(),
                            text: (await page.locator("body").innerText()).slice(0, 12_000),
                            links: await page
                                .locator("a")
                                .evaluateAll((links) =>
                                    links.map((link) => ({ text: link.textContent, href: link.getAttribute("href") })),
                                ),
                            overflow: await page.evaluate(
                                () => document.documentElement.scrollWidth > window.innerWidth,
                            ),
                        };
                    } finally {
                        await page.close();
                    }
                }
                throw new Error("Unknown evaluation command");
            } catch (error) {
                event.failure = String(error);
                throw error;
            } finally {
                event.ms = Math.round(performance.now() - started);
                events.push(event);
                await appendFile(join(root, "events.jsonl"), `${JSON.stringify(event)}\n`, { mode: 0o600 });
            }
        },
    };
}
