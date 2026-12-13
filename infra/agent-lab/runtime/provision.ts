import { join } from "node:path";
import { nativeJson, nativeRequest, sdk } from "../backend/gateway";
import type { LabConfig } from "../backend/types";
export async function provision(config: LabConfig, path: string) {
    const directory = config.root;
    const controlOrigin = config.origin.replace("agent.localhost", "control.localhost");
    if (!config.instanceId) {
        const administrator = await Bun.file(join(directory, "administrator.json")).json();
        const response = await fetch(`${config.providerUrl}/ulvia/operator/instances`, {
            method: "POST",
            headers: {
                authorization: `Bearer ${config.operatorToken}`,
                "content-type": "application/json",
                "idempotency-key": "persistent-agent-lab-v1",
            },
            body: JSON.stringify({
                label: "Conversational agent playground",
                cmsUrl: config.origin,
                gatewayUrl: config.origin,
                administrator,
            }),
            signal: AbortSignal.timeout(120_000),
        });
        const body = await response.json();
        if (!response.ok || body.instance?.status !== "ready") {
            throw new Error(`Lab instance provisioning failed (${response.status})`);
        }
        config.instanceId = body.instance.id;
        await Bun.write(path, JSON.stringify(config));
    }
    const controlAdmin = await Bun.file(join(directory, "control-administrator.json")).json();
    async function login(origin: string, credentials: { email: string; password: string }) {
        const response = await nativeRequest(
            config,
            "/.cms/call/ulvia/cms.access/login-password",
            {
                method: "POST",
                headers: { origin, "content-type": "application/json" },
                body: JSON.stringify(credentials),
            },
            origin,
        );
        if (!response.ok) {
            throw new Error(`CMS login failed (${response.status})`);
        }
        await response.body?.cancel();
        return response.headers
            .getSetCookie()
            .map((value) => value.split(";")[0])
            .join("; ");
    }
    const controlCookie = await login(controlOrigin, controlAdmin);
    try {
        await nativeJson(
            config,
            "/.cms/call/ulvia/cms.hosting/hosting/domains.claim",
            controlCookie,
            "POST",
            { instanceId: config.instanceId, origin: config.origin },
            controlOrigin,
        );
    } catch (error) {
        const listed = await nativeJson(
            config,
            "/.cms/call/ulvia/cms.hosting/hosting/domains.list",
            controlCookie,
            "QUERY",
            { instanceId: config.instanceId, after: null, limit: 50 },
            controlOrigin,
        );
        if (
            !listed.items?.some(
                (domain: { origin: string; state: string }) =>
                    domain.origin === config.origin && domain.state === "active",
            )
        ) {
            throw error;
        }
    }
    if (!config.pages) {
        const administrator = await Bun.file(join(directory, "administrator.json")).json();
        const cookie = await login(config.origin, administrator);
        const token = await nativeJson(config, "/.cms/call/ulvia/cms.access/personal-access-tokens", cookie, "POST", {
            name: "Agent lab provisioning",
            expiresAt: new Date(Date.now() + 900000).toISOString(),
        });
        const client = sdk(config, token.token);
        const pages = [];
        for (const [slug, title] of [
            ["agent-playground", "Agent playground"],
            ["agent-second-draft", "Second draft"],
        ]) {
            const created = await client.call<{ id: string; title: string }>("ulvia/cms.content", "pages.create", {
                path: `/${slug}`,
                title,
            });
            pages.push({ id: created.id, title: created.title });
        }
        await client.call("ulvia/cms.content", "pages.create", {
            path: "/agent-sentinel",
            title: "Protected sentinel",
        });
        await nativeJson(
            config,
            `/.cms/call/ulvia/cms.access/personal-access-tokens/${token.metadata.id}`,
            cookie,
            "DELETE",
        );
        config.pages = pages;
        await Bun.write(path, JSON.stringify(config));
    }
}
