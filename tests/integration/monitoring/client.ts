import { expect } from "bun:test";
import { repositoryApi } from "../instance/repository/client";

export function monitoringClient(origin: string, credentials: { cookie: string }) {
    const api = repositoryApi(origin);
    const request = (contract: string, id: string, input: unknown, command = false) =>
        api.request(
            contract,
            `${contract === "ulvia/cms.hosting" ? "/hosting/" : "/monitoring/"}${id}`,
            id === "processes.query" ? "GET" : command ? "POST" : "QUERY",
            id === "processes.query" ? undefined : input,
            credentials,
        );
    return {
        request,
        async hosting(id: string, input: unknown, command = false) {
            const response = await request("ulvia/cms.hosting", id, input, command);
            const body = await response.json();
            expect(response.status, `${id}: ${JSON.stringify(body)}`).toBe(200);
            return body;
        },
        async monitoring(id: string, input: unknown) {
            const response = await request("ulvia/cms.monitoring", id, input);
            const body = await response.json();
            expect(response.status, `${id}: ${JSON.stringify(body)}`).toBe(200);
            return body;
        },
    };
}
