import { accountCreatedEmail } from "@bernouy/official-workflows";
import { expect } from "bun:test";
import { resolve, join } from "node:path";
const root = process.env.ULVIA_APPLICATION_DIRECTORY ?? resolve(import.meta.dir, "../../../artifacts/agent-system");
const config = await Bun.file(join(root, "configuration.json")).json();
const credentials = await Bun.file(join(root, "administrator.json")).json();
const request = (path: string, input: unknown, cookie = "", method = "POST") =>
    fetch(new URL(path, "http://127.0.0.1:18800"), {
        method,
        headers: {
            host: new URL(config.origin).host,
            origin: config.origin,
            cookie,
            "content-type": "application/json",
        },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(30000),
    });
const login = await request("/.cms/call/ulvia/cms.access/login-password", credentials);
expect(login.status).toBe(200);
const cookie = login.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
await login.body?.cancel();
const workflowId = `agent-compatibility-${crypto.randomUUID()}`;
const response = await request(
    "/.cms/call/ulvia/cms.workflows/definitions/create",
    {
        workflowId,
        definitionJson: JSON.stringify(accountCreatedEmail.definition),
        parametersJson: JSON.stringify({
            templateId: crypto.randomUUID(),
            templateVersion: 1,
            recipient: "team@example.test",
        }),
    },
    cookie,
);
const body = await response.json();
expect(response.status, JSON.stringify(body)).toBe(200);
const read = await request("/.cms/call/ulvia/cms.workflows/definitions/get", { workflowId }, cookie, "QUERY");
expect(read.status).toBe(200);
expect(await read.json()).toEqual(body);
console.log("PASS: existing native Workflow definition creation and read-back remain compatible");
