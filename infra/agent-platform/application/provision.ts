import { join, resolve } from "node:path";
process.umask(0o077);
const root = process.env.ULVIA_APPLICATION_DIRECTORY ?? resolve(import.meta.dir, "../../../artifacts/agent-system"),
    file = join(root, "configuration.json");
const config = await Bun.file(file).json();
const operator = config.operatorRoot ? await Bun.file(join(config.operatorRoot, "configuration.json")).json() : config;
const api = async (origin: string, path: string, method: string, input: unknown, cookie = "") => {
    const response = await fetch(new URL(path, `http://127.0.0.1:${new URL(config.origin).port}`), {
        method,
        headers: { host: new URL(origin).host, origin, cookie, "content-type": "application/json" },
        ...(input === undefined ? {} : { body: JSON.stringify(input) }),
        redirect: "error",
        signal: AbortSignal.timeout(120000),
    });
    if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`CMS ${path} failed (${response.status})`);
    }
    return response;
};
if (!config.instanceId) {
    const administrator = await Bun.file(join(root, "administrator.json")).json();
    const response = await fetch(
        `http://127.0.0.1:${Number(new URL(config.origin).port) + 3}/ulvia/operator/instances`,
        {
            method: "POST",
            headers: {
                authorization: `Bearer ${operator.operatorToken}`,
                "content-type": "application/json",
                "idempotency-key": config.creationKey,
            },
            body: JSON.stringify({
                label: "Native system agent playground",
                cmsUrl: config.origin,
                gatewayUrl: config.origin,
                administrator,
            }),
            signal: AbortSignal.timeout(120000),
        },
    );
    const body = await response.json();
    if (!response.ok || body.instance?.status !== "ready") {
        throw new Error(`Instance creation failed (${response.status}, ${body.instance?.status ?? "no state"})`);
    }
    config.instanceId = body.instance.id;
    await Bun.write(file, JSON.stringify(config));
}
const credentials = await Bun.file(join(config.operatorRoot ?? root, "control-administrator.json")).json();
const login = await api(config.controlOrigin, "/.cms/call/ulvia/cms.access/login-password", "POST", credentials);
const cookie = login.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
await login.body?.cancel();
const listed = await (
    await api(
        config.controlOrigin,
        "/.cms/call/ulvia/cms.hosting/hosting/domains.list",
        "QUERY",
        { instanceId: config.instanceId, after: null, limit: 50 },
        cookie,
    )
).json();
if (
    !listed.items.some(
        (domain: { origin: string; state: string }) => domain.origin === config.origin && domain.state === "active",
    )
) {
    await (
        await api(
            config.controlOrigin,
            "/.cms/call/ulvia/cms.hosting/hosting/domains.claim",
            "POST",
            { instanceId: config.instanceId, origin: config.origin },
            cookie,
        )
    ).body?.cancel();
}
console.log(`Native conversational agent instance provisioned: ${config.origin}/.cms/agents`);
