import { resolve, join } from "node:path";
import { expect } from "bun:test";
const root = process.env.ULVIA_APPLICATION_DIRECTORY ?? resolve(import.meta.dir, "../../../artifacts/agent-system");
const config = await Bun.file(join(root, "configuration.json")).json();
const credentials = await Bun.file(join(root, "administrator.json")).json();
const origin = config.origin;
const request = async (path: string, method: string, input: unknown, cookie = "", keyed = false) =>
    fetch(new URL(path, `http://127.0.0.1:${new URL(config.origin).port}`), {
        method,
        headers: {
            host: new URL(origin).host,
            origin,
            cookie,
            "content-type": "application/json",
            ...(keyed ? { "idempotency-key": crypto.randomUUID() } : {}),
        },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(30000),
    });
const login = await request("/.cms/call/ulvia/cms.access/login-password", "POST", credentials);
expect(login.status).toBe(200);
const cookie = login.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
await login.body?.cancel();
const call = async (name: string, input: unknown, query = false) => {
    const response = await request(
        "/.cms/call/ulvia/agents/agents/" + name.replaceAll(".", "/"),
        query ? "QUERY" : "POST",
        input,
        cookie,
        !query,
    );
    const body = await response.json();
    if (!response.ok) {
        throw new Error(`Agents ${name}: ${response.status} ${JSON.stringify(body)}`);
    }
    return body;
};
const conversation = await call("conversations.open", {
    id: crypto.randomUUID(),
    title: "Native agent end-to-end verification",
});
const message = Bun.argv[2] ?? "Bonjour, réponds simplement que tu es l’agent intégré à cette instance CMS.";
await call("runs.start", { conversationId: conversation.id, expectedRevision: conversation.revision, message });
const deadline = Date.now() + 650000;
let result;
for (;;) {
    result = await call("conversations.inspect", { conversationId: conversation.id }, true);
    const run = result.runs.at(-1);
    if (run.state !== "running") {
        break;
    }
    if (Date.now() > deadline) {
        throw new Error("Native agent did not finish in its deadline");
    }
    await Bun.sleep(2000);
}
await Bun.write(join(root, "journey-result.json"), JSON.stringify(result, null, 2));
console.log(
    JSON.stringify({
        conversationId: conversation.id,
        state: result.runs.at(-1).state,
        error: result.runs.at(-1).error,
        steps: result.runs.at(-1).steps,
        usage: result.runs.at(-1).usage,
    }),
);
expect(result.runs.at(-1).state).toBe("succeeded");
expect(result.messages.at(-1).role).toBe("assistant");
