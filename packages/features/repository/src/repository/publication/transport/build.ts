import { randomUUID } from "node:crypto";
import type { RepositoryConnection } from "./connection";
import type { RepositoryPublicationTracking } from "../types";
import { RepositoryRequestError } from "../../core/errors";
import { RepositoryHttpError } from "repository/repository-http/errors";
import { RepositoryUnavailableError, retryableRepositoryFailure } from "repository/repository-http/failure";
import { publicationBuildStatusOutputSchema } from "repository/application/registry/schemas/publications/builds";

/** Each request is short. The host's durable operation continues across client disconnects. */
export async function publishSourceBuild(
    connection: RepositoryConnection,
    input: { namespace: string; namespaceRevision: number; uploadId: string },
    tracking?: RepositoryPublicationTracking,
    operationId: string | null = null,
    commandKey: string = randomUUID(),
) {
    if (!operationId) {
        await tracking?.write({ uploadId: input.uploadId, operationId: null, commandKey });
        const receipt = await connection.readJson(
            await connection.request(
                "v1/uploads/build",
                {
                    method: "POST",
                    signal: AbortSignal.timeout(10_000),
                    body: JSON.stringify(input),
                    headers: {
                        "content-type": "application/json",
                        "idempotency-key": `collection-build:${commandKey}`,
                    },
                },
                true,
            ),
            undefined,
            "source build",
        );
        const acceptedId = (receipt as { operationId?: unknown })?.operationId;
        if (typeof acceptedId !== "string" || !/^[a-f0-9-]{36}$/u.test(acceptedId)) {
            throw new Error("Repository returned an invalid build operation receipt");
        }
        operationId = acceptedId;
        await tracking?.write({ uploadId: input.uploadId, operationId, commandKey });
    }
    const deadline = Date.now() + 15 * 60_000;
    let failures = 0;
    for (;;) {
        let output: unknown;
        try {
            output = await connection.json(
                "v1/uploads/build-status",
                "QUERY",
                { ...input, operationId },
                true,
                1024 * 1024,
                AbortSignal.timeout(Math.max(1, Math.min(10_000, deadline - Date.now()))),
            );
            failures = 0;
        } catch (error) {
            if (error instanceof RepositoryRequestError && error.response?.status === 404) {
                throw new RepositoryRequestError(
                    "NOT_FOUND",
                    "The saved Repository build or upload is unavailable or expired. Prepare the exact sources again against the same Repository before publishing; do not change the version.",
                    undefined,
                    undefined,
                    error.response,
                    { cause: error },
                );
            }
            if (!retryableRepositoryFailure(error) || ++failures > 6 || Date.now() >= deadline) {
                throw error;
            }
            await new Promise((resolve) => setTimeout(resolve, Math.min(250 * 2 ** (failures - 1), 4000)));
            continue;
        }
        const operation = publicationBuildStatusOutputSchema.parse(output);
        if (operation.operationId !== operationId) {
            throw new Error("Repository build operation identity changed");
        }
        if (operation.status === "succeeded" && operation.result) {
            return operation.result;
        }
        if (operation.status === "failed") {
            if (!["REJECTED", "NOT_FOUND", "ACTOR_UNAVAILABLE"].includes(operation.errorCode ?? "")) {
                // The previous operation is terminal. A later exact retry may start a new
                // attempt; a lost command response always retains its original key.
                await tracking?.write({ uploadId: input.uploadId, operationId: null, commandKey: randomUUID() });
                throw new RepositoryHttpError(503, undefined, { reason: "http", phase: "source build", status: 503 });
            }
            if (operation.errorOutput) {
                await connection.readJson(
                    Response.json({ error: { code: "REJECTED", output: operation.errorOutput } }, { status: 409 }),
                    undefined,
                    "source build",
                );
            }
            throw new RepositoryRequestError(
                "REJECTED",
                `Repository build failed (${operation.errorCode ?? "unknown"})`,
            );
        }
        if (Date.now() >= deadline) {
            throw new RepositoryUnavailableError({ reason: "timeout", phase: "source build", durationMs: 15 * 60_000 });
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
    }
}
