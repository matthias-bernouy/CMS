import type { IncomingMessage, ServerResponse } from "node:http";
import { UlviaClientError } from "@bernouy/ulvia-client";
import { connectionPage } from "./page";
import { connectionForm } from "./form";
import { protectResponse, readForm } from "./protocol";

export type ConnectionResult = Readonly<{
    connected: boolean;
    origin: string;
    reason?: "cancelled" | "expired" | "attempt_limit" | "closed";
}>;

export function connectionHandler(options: {
    origin: string;
    url: string;
    signal: AbortSignal;
    connect: (token: string) => Promise<void>;
    connectPassword: (email: string, password: string) => Promise<void>;
    finish: (result: ConnectionResult) => void;
}) {
    const local = new URL(options.url);
    let busy = false;
    let attempts = 0;
    return async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
        protectResponse(response);
        const cancel = request.url === local.pathname + "/cancel";
        if (
            options.signal.aborted ||
            request.headers.host !== local.host ||
            (request.url !== local.pathname && !cancel) ||
            ![undefined, "none", "same-origin"].includes(request.headers["sec-fetch-site"] as string | undefined) ||
            (request.headers.origin !== undefined && request.headers.origin !== local.origin)
        ) {
            response.writeHead(403).end("This connection page is unavailable.");
            return;
        }
        if (request.method === "GET" && !cancel) {
            response.end(connectionPage(options.origin, local.pathname));
            return;
        }
        if (request.method !== "POST" || request.headers.origin !== local.origin) {
            response.writeHead(403).end("Please submit the connection form.");
            return;
        }
        if (busy) {
            response.writeHead(409).end("A connection attempt is already in progress.");
            return;
        }
        busy = true;
        try {
            const form = connectionForm(await readForm(request), local.pathname.slice(1));
            if (cancel) {
                response.once("finish", () =>
                    options.finish({ connected: false, origin: options.origin, reason: "cancelled" }),
                );
                response.end(connectionPage(options.origin, local.pathname, "Connection cancelled.", "closed"));
                return;
            }
            attempts += 1;
            const token = form.mode === "token" ? form.token : "";
            let message = "Enter a valid personal access token.";
            if (form.mode === "password" || /^pat_[A-Za-z0-9_-]{43}$/u.test(token)) {
                try {
                    if (form.mode === "password") {
                        await options.connectPassword(form.email, form.password);
                    } else {
                        await options.connect(token);
                    }
                    response.once("finish", () => options.finish({ connected: true, origin: options.origin }));
                    response.end(
                        connectionPage(options.origin, local.pathname, "Your connection has been saved.", "connected"),
                    );
                    return;
                } catch (error) {
                    message =
                        form.mode === "password"
                            ? "Sign-in could not be completed. Check the site's administrator credentials and try again, or use a personal access token."
                            : error instanceof UlviaClientError && [401, 403].includes(error.status)
                              ? "This token was refused. Check its permissions or create a new token."
                              : "The connection could not be saved. Check the site is reachable and try again.";
                }
            }
            const exhausted = attempts >= 5;
            if (exhausted) {
                response.once("finish", () =>
                    options.finish({ connected: false, origin: options.origin, reason: "attempt_limit" }),
                );
            }
            response
                .writeHead(400)
                .end(
                    connectionPage(
                        options.origin,
                        local.pathname,
                        exhausted
                            ? "Too many unsuccessful attempts. Return to your assistant to start again."
                            : message,
                        exhausted ? "closed" : "form",
                        form.mode,
                    ),
                );
        } catch {
            if (!response.destroyed) {
                response.writeHead(400).end("Invalid or oversized connection form.");
            }
        } finally {
            busy = false;
        }
    };
}
