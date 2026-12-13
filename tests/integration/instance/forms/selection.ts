import { repositoryApi } from "../repository/client";

const installations = "ulvia/cms.installations";
const sourceId = "ulvia/cms.forms";

export async function formsSelection(origin: string, cookie: string) {
    const api = repositoryApi(origin);
    const read = async (path: string, body?: unknown) => {
        const response = await api.request(installations, path, body ? "QUERY" : "GET", body, { cookie });
        if (!response.ok) {
            await response.body?.cancel();
            throw new Error(`Source discovery failed: ${response.status}`);
        }
        return response.json();
    };
    const state = await read("/sources/selections/get");
    const page = await read("/sources/installations/list", { sourceId, limit: 2 });
    const candidate = page.items[0];
    if (
        page.items.length !== 1 ||
        page.nextCursor ||
        candidate.sourceId !== sourceId ||
        candidate.status !== "enabled" ||
        candidate.reportedStatus !== "ready"
    ) {
        throw new Error("Expected one ready Forms Source installation");
    }
    const { installationId, digest, version } = candidate;
    return {
        expectedRevision: state.revision,
        grants: state.grants,
        selections: [
            ...state.selections.filter((pin: { sourceId: string }) => pin.sourceId !== sourceId),
            { sourceId, installationId, digest, version },
        ],
    };
}
export async function selectForms(origin: string, cookie: string) {
    const input = await formsSelection(origin, cookie);
    const response = await repositoryApi(origin).request(installations, "/sources/selections/replace", "POST", input, {
        cookie,
    });
    if (!response.ok) {
        throw new Error(`Forms Source selection failed: ${response.status} ${await response.text()}`);
    }
    return response.json();
}
