import { expect, test } from "bun:test";
import { getRepositoryBytes } from "repository/repository-http/getBytes";
import { repositoryFailureDetails, repositoryTransportFailure } from "repository/repository-http/failure";

const base = new URL("https://repository.example/");

test.each([408, 425, 429, 500, 502, 503, 504])(
    "safe reads retry HTTP %i with a bounded request count",
    async (status) => {
        let requests = 0;
        const bytes = await getRepositoryBytes(base, "catalogue", "catalogue", {
            request: async () =>
                ++requests < 3 ? new Response("private upstream details", { status }) : new Response("ok"),
        });
        expect(new TextDecoder().decode(bytes)).toBe("ok");
        expect(requests).toBe(3);
    },
);

test.each([400, 401, 403, 404, 409, 422])("HTTP %i is returned once with safe structured facts", async (status) => {
    let requests = 0;
    const error = await getRepositoryBytes(base, "release", "metadata", {
        request: async () => {
            requests++;
            return new Response("private upstream details", { status });
        },
    }).catch((error: unknown) => error);
    expect(requests).toBe(1);
    expect(repositoryFailureDetails(error)).toMatchObject({
        reason: "http",
        status,
        phase: "metadata read",
        origin: base.origin,
    });
});

test("repeated transient failures stop after three attempts and oversized responses are never retried", async () => {
    let requests = 0;
    await expect(
        getRepositoryBytes(base, "release", "metadata", {
            request: async () => {
                requests++;
                return new Response("busy", { status: 503 });
            },
        }),
    ).rejects.toMatchObject({ status: 503 });
    expect(requests).toBe(3);
    requests = 0;
    await expect(
        getRepositoryBytes(base, "release", "metadata", {
            maxBytes: 2,
            request: async () => {
                requests++;
                return new Response("oversized");
            },
        }),
    ).rejects.toThrow("response too large");
    expect(requests).toBe(1);
});

test("cancellation releases a stalled response body and does not retry or disclose the cause", async () => {
    const controller = new AbortController();
    let cancelled = 0;
    let requests = 0;
    const pending = getRepositoryBytes(base, "release", "metadata", {
        signal: controller.signal,
        request: async () => {
            requests++;
            return new Response(
                new ReadableStream({
                    start() {
                        setTimeout(() => controller.abort(new Error("pat_secret")), 10);
                    },
                    cancel() {
                        cancelled++;
                    },
                }),
            );
        },
    });
    const error = await pending.catch((error: unknown) => error);
    expect(repositoryFailureDetails(error)).toMatchObject({ reason: "cancelled", phase: "metadata read" });
    expect(String(error)).not.toContain("pat_secret");
    expect(cancelled).toBe(1);
    expect(requests).toBe(1);
});

test("an abort timeout retains its reason even when fetch throws a generic abort error", async () => {
    const signal = AbortSignal.timeout(1);
    await Bun.sleep(5);
    const error = repositoryTransportFailure(
        new DOMException("private", "AbortError"),
        "status",
        base.origin,
        performance.now(),
        signal,
    );
    expect(repositoryFailureDetails(error)?.reason).toBe("timeout");
    expect(error.message).not.toContain("private");
});

import { RepositoryConnection } from "repository/repository/publication/transport/connection";

test("publication response timeouts cancel the body and expose the phase without private details", async () => {
    let cancelled = 0;
    const connection = new RepositoryConnection(base.origin, undefined, {
        request: async () =>
            new Response(
                new ReadableStream({
                    cancel() {
                        cancelled++;
                    },
                }),
            ),
    });
    const error = await connection
        .json("v1/uploads/build-status", "QUERY", {}, false, 1024, AbortSignal.timeout(20))
        .catch((error: unknown) => error);
    expect(repositoryFailureDetails(error)).toMatchObject({
        reason: "timeout",
        phase: "source build status",
        origin: base.origin,
    });
    expect(cancelled).toBe(1);
});
