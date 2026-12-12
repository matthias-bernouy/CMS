import { publicationResponseError, publicationPhase } from "./diagnostics";
import type { RepositoryFetch } from "repository/repository-http/getBytes";
import { RepositoryRequestError } from "../../core/errors";
import { repositoryErrorBody, RepositoryResponseTooLargeError } from "repository/repository-http/errors";
import { parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import { boundedResponseBytes, repositoryUrl } from "./index";
import type { RepositoryConnectionCredential } from "./credentials";
import { repositoryTransportFailure } from "repository/repository-http/failure";

export class RepositoryConnection {
    readonly base: URL;
    private readonly fetcher: RepositoryFetch;
    private readonly responseStarts = new WeakMap<Response, number>();
    private readonly responseSignals = new WeakMap<Response, AbortSignal>();
    constructor(
        origin: string,
        private readonly credential?: RepositoryConnectionCredential,
        options: Readonly<{ allowInsecureHttp?: boolean; request?: RepositoryFetch }> = {},
    ) {
        this.fetcher = options.request ?? ((url, init) => fetch(url, init));
        this.base = repositoryUrl(origin, options);
        if (credential && credential.origin !== this.base.origin) {
            throw new Error("Repository credentials belong to a different origin");
        }
    }

    async identity(signal?: AbortSignal): Promise<string> {
        const value = (await this.json("v1/info", "GET", undefined, false, 1024 * 1024, signal)) as {
            repositoryId?: unknown;
            protocol?: unknown;
        };
        if (
            value.protocol !== "ulvia-repository/v1" ||
            typeof value.repositoryId !== "string" ||
            !/^[A-Za-z0-9._:-]{1,128}$/u.test(value.repositoryId)
        ) {
            throw new Error("Repository returned an invalid identity");
        }
        return value.repositoryId;
    }

    async json(
        path: string,
        method: string,
        input?: unknown,
        authenticated = false,
        maximum = 1024 * 1024,
        signal?: AbortSignal,
    ): Promise<unknown> {
        const response = await this.request(
            path,
            {
                method,
                signal,
                ...(input === undefined
                    ? {}
                    : { body: JSON.stringify(input), headers: { "content-type": "application/json" } }),
            },
            authenticated,
        );
        return this.readJson(response, maximum, publicationPhase(path));
    }

    async readJson(response: Response, maximum = 1024 * 1024, phase?: string): Promise<unknown> {
        if (!response.ok) {
            const body = await repositoryErrorBody(response);
            throw publicationResponseError(response, body, phase, this.responseStarts.get(response));
        }
        if (response.status === 204) {
            return null;
        }
        let bytes: Uint8Array;
        const signal = this.responseSignals.get(response);
        try {
            bytes = await boundedResponseBytes(response, maximum, signal);
        } catch (error) {
            if (error instanceof RepositoryResponseTooLargeError) {
                throw error;
            }
            throw repositoryTransportFailure(
                error,
                phase ?? "response",
                this.base.origin,
                this.responseStarts.get(response) ?? performance.now(),
                signal,
            );
        }
        return parseStrictJson(bytes, maximum, 64);
    }

    async request(path: string, init: RequestInit = {}, authenticated = false): Promise<Response> {
        const signal = init.signal ?? AbortSignal.timeout(120_000);
        const url = new URL(path, this.base);
        if (
            url.origin !== this.base.origin ||
            !url.pathname.startsWith(this.base.pathname) ||
            url.username ||
            url.password
        ) {
            throw new Error("Repository request is outside the configured endpoint");
        }
        const headers = new Headers(init.headers);
        headers.set("accept", "application/json");
        if (authenticated) {
            if (!this.credential || (await this.identity(signal)) !== this.credential.repositoryId) {
                throw new RepositoryRequestError(
                    "REJECTED",
                    "Repository identity changed or credentials are unavailable",
                );
            }
            const token = await this.credential.resolveToken();
            if (!/^pat_[A-Za-z0-9_-]{43}$/u.test(token)) {
                throw new Error("Repository personal access token is invalid");
            }
            headers.set("authorization", `Bearer ${token}`);
        }
        const startedAt = performance.now();
        try {
            const response = await this.fetcher(url, {
                ...init,
                headers,
                redirect: "error",
                signal,
            });
            this.responseStarts.set(response, startedAt);
            this.responseSignals.set(response, signal);
            return response;
        } catch (error) {
            throw repositoryTransportFailure(error, publicationPhase(path) ?? "request", url.origin, startedAt, signal);
        }
    }
}
