import { expect, test } from "bun:test";
import { RepositoryUnavailableError, repositoryFailureMessage } from "@bernouy/repository/repository/publication";
import { DefaultProviderCapabilityDispatcher } from "@bernouy/ulvia-provider";
import { createMemoryLogger } from "@bernouy/logging/testing";
import { mountInstallations } from "../../installations/mount";
import { context, invokeHttp, resolvedContract } from "../fixtures";

test.each(["timeout", "network", "busy", "http"] as const)(
    "Repository %s keeps actionable facts through SDK mapping and HTTP schema projection",
    async (reason) => {
        const contract = await resolvedContract("ulvia/cms.installations");
        const dispatcher = new DefaultProviderCapabilityDispatcher();
        const memory = createMemoryLogger({ service: "provider" });
        const failure = {
            reason,
            phase: "catalogue read",
            origin: "https://repository.example",
            durationMs: 10000,
            ...(reason === "http" ? { status: 503 } : {}),
        };
        await mountInstallations(dispatcher, {
            sources: {
                catalogue: async () => {
                    throw new RepositoryUnavailableError(failure, new Error("pat_private-token database password"));
                },
            } as never,
        });
        const response = await invokeHttp(contract, dispatcher, "list-available-collections", {}, "fr", memory.logger);
        expect(response.status).toBe(503);
        const body = await response.text();
        expect(JSON.parse(body)).toEqual({
            error: {
                code: "CORE_UNAVAILABLE",
                output: { message: repositoryFailureMessage(failure), repositoryFailure: failure },
            },
        });
        expect(body).not.toContain("pat_private-token");
        expect(body).not.toContain("password");
        await expect(
            dispatcher.invoke(
                "ulvia/cms.installations",
                "list-available-collections",
                {},
                context("en", contract.release.version),
            ),
        ).rejects.toMatchObject({ code: "CORE_UNAVAILABLE", output: { repositoryFailure: failure } });
        const records = memory.records.filter((record) => record.event === "provider.capability.rejected");
        expect(records).toHaveLength(1);
        expect(records[0]!.attributes?.reason).toBe(`repository.${reason}`);
    },
);
