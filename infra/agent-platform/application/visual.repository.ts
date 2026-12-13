import { resolve, join } from "node:path";
process.umask(0o077);
const root = resolve(import.meta.dir, "../../../artifacts/agent-system/visual");
const config = await Bun.file(join(root, "configuration.json")).json();
const credentials = await Bun.file(join(root, "administrator.json")).json();
let cookie = "";
const api = async (path: string, method: string, input?: unknown) => {
    const response = await fetch(new URL(`/.cms/call/${path}`, "http://127.0.0.1:18800"), {
        method,
        headers: {
            host: new URL(config.origin).host,
            origin: config.origin,
            cookie,
            "content-type": "application/json",
        },
        ...(input === undefined ? {} : { body: JSON.stringify(input) }),
        signal: AbortSignal.timeout(120000),
    });
    if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`Fixture setup ${path} failed (${response.status})`);
    }
    if (path.endsWith("login-password")) {
        cookie = response.headers
            .getSetCookie()
            .map((c) => c.split(";")[0])
            .join("; ");
    }
    return response.json();
};
await api("ulvia/cms.access/login-password", "POST", credentials);
let repository = await api("ulvia/cms.installations/initialization/repository", "GET");
if (!repository.repositoryEnabled) {
    repository = await api("ulvia/cms.installations/initialization/repository/create", "POST", {
        expectedRevision: repository.revision,
    });
}
if (!repository.repositoryEnabled || repository.url !== config.origin) {
    throw new Error("The test Registry is not active on the expected instance");
}
const connection = await api("ulvia/cms.authoring/get-connection", "GET");
if (!connection.configured) {
    const tokenFile = join(root, "publication-credential.json");
    if (!(await Bun.file(tokenFile).exists())) {
        const token = await api("ulvia/cms.access/personal-access-tokens", "POST", {
            name: "Local visual agent fixture publication",
            expiresAt: new Date(Date.now() + 86400000).toISOString(),
        });
        await Bun.write(tokenFile, JSON.stringify(token));
    }
    const saved = await Bun.file(tokenFile).json();
    await api("ulvia/cms.authoring/configure-connection", "POST", { token: saved.token });
}
const namespaces = await api("ulvia/cms.authoring/list-namespaces", "QUERY", { namespace: "courtside-lab", limit: 1 });
if (
    !namespaces.items.some(
        (item: { namespace: string; access: string }) => item.namespace === "courtside-lab" && item.access === "owned",
    )
) {
    await api("ulvia/cms.authoring/claim-namespace", "POST", { namespace: "courtside-lab" });
}
console.log(
    JSON.stringify({
        passed: true,
        registryEnabled: true,
        publicationConnectionConfigured: true,
        origin: config.origin,
    }),
);
