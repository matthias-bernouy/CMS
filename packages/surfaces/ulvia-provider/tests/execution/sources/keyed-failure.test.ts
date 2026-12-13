import { expect, test } from "bun:test";
import { createOfficialSource, loadOfficialSourceInventory } from "@bernouy/ulvia-provider/sources";
import { ProviderCapabilityDispatchError } from "@bernouy/cms-gateway/provider/server";
import { signSourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import { officialSourceFixture } from "./fixture";
import type { SourceRuntimeOptions } from "@bernouy/ulvia-sdk/runtime";

test("native official keyed refusals reconstruct localization after code-only replay and recheck grants", async () => {
    const build = (await loadOfficialSourceInventory()).implementations.find(
        ({ source }) => source.release.sourceId === "ulvia/cms.emailer.smtp",
    )!;
    const f = await officialSourceFixture(build, "source-smtp-fixture-signing-key-with-adequate-length", {
        instanceId: "instance:smtp",
        siteId: "default",
    });
    let allowed = true;
    let executions = 0;
    let attempts = 0;
    let receipt: { code: string; status: number } | undefined;
    f.options.authorize = async () => allowed;
    const executeKeyed: NonNullable<SourceRuntimeOptions["executeKeyed"]> = async (_invocation, execute) => {
        attempts++;
        if (!receipt) {
            try {
                await execute();
                throw new Error("Expected refusal");
            } catch (error) {
                if (!(error instanceof ProviderCapabilityDispatchError)) {
                    throw error;
                }
                receipt = { code: error.code, status: error.status };
            }
        }
        throw new ProviderCapabilityDispatchError(receipt.code, receipt.status);
    };
    const unavailable = async (): Promise<never> => {
        throw new Error("No SMTP administration expected");
    };
    const runtime = await createOfficialSource(
        f.pin,
        {
            emailer: {
                send: async () => {
                    executions++;
                    throw new Error("Private backend diagnostic");
                },
                isEnabled: async () => false,
                getConfiguration: unavailable,
                updateConfiguration: unavailable,
            },
        },
        { ...f.options, executeKeyed },
    );
    const parent = build.dependencies.find(({ release }) => release.sourceId === "ulvia/cms.emailer")!;
    const request = () => {
        const claims = f.claims("emailer.send", {
            actor: { kind: "administrator", subjectId: "private-alias" },
            requested: { sourceId: parent.release.sourceId, version: parent.release.version, digest: parent.digest },
        });
        return new Request("https://smtp.test/send", {
            method: "POST",
            headers: {
                authorization: `Bearer ${signSourceInvocationToken(f.secret, claims)}`,
                "x-ulvia-request-id": claims.requestId,
                "content-type": "application/json",
                "idempotency-key": "same-message",
                "accept-language": "fr",
            },
            body: JSON.stringify({ toEmail: "fixture@example.test", subject: "Subject", text: "Private message body" }),
        });
    };
    const first = await runtime.fetch(request());
    const replay = await runtime.fetch(request());
    expect(first.status).toBe(503);
    expect(replay.status).toBe(503);
    const body = await first.json();
    expect(body).toMatchObject({ error: { code: "CORE_UNAVAILABLE", output: { message: expect.any(String) } } });
    expect(body).toEqual(await replay.json());
    expect(JSON.stringify(body)).not.toContain("Private backend diagnostic");
    expect(first.headers.get("content-language")).toBe("fr");
    expect(executions).toBe(1);
    expect(attempts).toBe(2);
    expect(receipt).toEqual({ code: "CORE_UNAVAILABLE", status: 503 });
    allowed = false;
    expect((await runtime.fetch(request())).status).toBe(403);
    expect(attempts).toBe(2);
});
