import { expect, test } from "bun:test";
import { ControlProviderClient } from "../../../src/runtime/gateway/ControlProviderClient";
import { InstallationsProviderTransport } from "../../../src/runtime/gateway/InstallationsProviderTransport";
import { INSTALLATIONS_CONTRACT, installationsControlContract } from "../../../src/runtime/gateway/control";
import { packGatewayRoute } from "@bernouy/cms-gateway/protocol";
import { gatewayRoute } from "../../../../../../tests/integration/gateway/fixtures";

test("negotiated compact routes share exact definitions while reading mutable authority again, without retries", async () => {
    let route = await gatewayRoute();
    let fail = false;
    const calls: { path: string; known: string[] }[] = [];
    const control = new ControlProviderClient(
        new InstallationsProviderTransport("http://control.test:5103", "control-token-" + "t".repeat(40), (async (
            url,
            init,
        ) => {
            const input = JSON.parse(String(init?.body));
            calls.push({ path: new URL(url.toString()).pathname, known: input.known });
            const headers = new Headers(init?.headers);
            expect(headers.get("x-ulvia-contract-version")).toBe(INSTALLATIONS_CONTRACT.version);
            expect(headers.get("x-ulvia-capability-id")).toBe("gateway.route.snapshot");
            if (fail) {
                return new Response(null, { status: 503 });
            }
            return Response.json(await packGatewayRoute(route, input.known));
        }) as typeof fetch),
    );
    const read = async () => {
        const value = await control.readGatewayRoute("ulvia/catalog");
        if (!value || typeof value === "string") {
            throw new Error("Expected compact route");
        }
        return value.route;
    };
    expect(control.supportsCompactGateway).toBe(true);
    expect(control.supportsCompactCatalogue).toBe(true);
    expect(await read()).toEqual(route);
    route = { ...route, installation: { ...route.installation, revision: 3 } };
    expect((await read()).installation.revision).toBe(3);
    expect(calls[0]!.known).toEqual([]);
    expect(calls[1]!.known).toHaveLength(2);
    fail = true;
    await expect(control.readGatewayRoute("ulvia/catalog")).rejects.toMatchObject({ status: 503 });
    expect(calls).toHaveLength(3);
    fail = false;
    await control.readGatewayRoute("ulvia/catalog");
    expect(calls[3]!.known).toHaveLength(2);
});

test("ready reports with a withdrawn control pin refuse negotiation", async () => {
    const route = await gatewayRoute();
    const old = {
        contractId: "ulvia/cms.installations",
        version: "1.4.2",
        digest: "sha256:59f764502bde4b642609b6bd4d0cf3b7d0ba58444972cb48027a8b1ddb2acdf1",
    };
    expect(INSTALLATIONS_CONTRACT.version).toBe("3.0.0");
    const previousHttp = {
        contractId: "ulvia/cms.installations",
        version: "2.0.1",
        digest: "sha256:a076d0f738156169d84ccb56d72fed9ab7e13575d7c312e61d8eea1f451f3f3a",
    };
    expect(() =>
        installationsControlContract({
            ...route.installation.observation!.report,
            implementations: [{ ...previousHttp, status: "ready" }],
        }),
    ).toThrow("does not expose the required control contract");
    const report = {
        ...route.installation.observation!.report,
        implementations: [{ ...old, status: "ready" as const }],
    };
    expect(() => installationsControlContract(report)).toThrow("does not expose the required control contract");
    expect(
        installationsControlContract({
            ...report,
            implementations: [...report.implementations, { ...INSTALLATIONS_CONTRACT, status: "ready" }],
        }),
    ).toEqual(INSTALLATIONS_CONTRACT);
});
