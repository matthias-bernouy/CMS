import { join, resolve } from "node:path";
const root = resolve(import.meta.dir, "../../../artifacts/agent-system/visual");
const config = await Bun.file(join(root, "configuration.json")).json();
const credentials = await Bun.file(join(root, "administrator.json")).json();
const { conversationId } = await Bun.file(join(root, "design-conversation.json")).json();
const headers = { host: new URL(config.origin).host, origin: config.origin, "content-type": "application/json" };
const login = await fetch("http://127.0.0.1:18800/.cms/call/ulvia/cms.access/login-password", {
    method: "POST",
    headers,
    body: JSON.stringify(credentials),
});
if (!login.ok) {
    throw new Error(`Login failed (${login.status})`);
}
const cookie = login.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
await login.body?.cancel();
const response = await fetch("http://127.0.0.1:18800/.cms/call/ulvia/agents/agents/conversations/get", {
    method: "QUERY",
    headers: { ...headers, cookie },
    body: JSON.stringify({ conversationId }),
});
if (!response.ok) {
    throw new Error(`Conversation read failed (${response.status})`);
}
const value = await response.json();
await Bun.write(join(root, "design-result.json"), JSON.stringify(value, null, 2));
const run = value.runs.at(-1);
console.log(
    JSON.stringify({
        conversationId,
        state: run?.state ?? "not-started",
        steps: run?.steps,
        error: run?.error,
        knownTokens: run?.usage.input + run?.usage.output,
    }),
);
