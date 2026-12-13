import * as archiveAsset from "./presentation/archive.asset.js" with { type: "text" };
import * as feedbackAsset from "./presentation/feedback.asset.js" with { type: "text" };
import * as messageAsset from "./presentation/message.asset.js" with { type: "text" };
import * as historyAsset from "./presentation/history.asset.js" with { type: "text" };
import * as metricsAsset from "./presentation/metrics.asset.js" with { type: "text" };
import * as permissionsAsset from "./permissions.asset.js" with { type: "text" };
import * as documentAsset from "./document.html" with { type: "text" };
import * as styleAsset from "./style.css" with { type: "text" };
import * as appAsset from "./app.asset.js" with { type: "text" };
import * as transcriptAsset from "./presentation/transcript.asset.js" with { type: "text" };
import * as workspaceAsset from "./workspace.asset.js" with { type: "text" };
import type EdgeCms from "../../EdgeCms";
function textAsset(module: object): string {
    const value = Reflect.get(module, "default");
    if (typeof value !== "string") {
        throw new TypeError("Agent assets require Bun's text loader");
    }
    return value;
}
const headers = {
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-frame-options": "DENY",
    "content-security-policy":
        "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};
/** Presentation only. Access sessions and Agents operations use the ordinary admitted Gateway routes. */
export function mountAgentRoutes(edge: EdgeCms) {
    const document = textAsset(documentAsset).replaceAll("/.cms/agents/", `${edge.basePath}/.cms/agents/`);
    for (const path of ["/.cms/agents", "/.cms/agents/"]) {
        edge.runner.get(
            path,
            () => new Response(document, { headers: { ...headers, "content-type": "text/html; charset=utf-8" } }),
        );
    }
    for (const [path, body, type] of [
        ["style.css", textAsset(styleAsset), "text/css"],
        ["permissions.asset.js", textAsset(permissionsAsset), "text/javascript"],
        ["app.asset.js", textAsset(appAsset), "text/javascript"],
        ["workspace.asset.js", textAsset(workspaceAsset), "text/javascript"],
        ["transcript.asset.js", textAsset(transcriptAsset), "text/javascript"],
        ["metrics.asset.js", textAsset(metricsAsset), "text/javascript"],
        ["message.asset.js", textAsset(messageAsset), "text/javascript"],
        ["archive.asset.js", textAsset(archiveAsset), "text/javascript"],
        ["history.asset.js", textAsset(historyAsset), "text/javascript"],
        ["feedback.asset.js", textAsset(feedbackAsset), "text/javascript"],
    ]) {
        edge.runner.get(
            `/.cms/agents/${path}`,
            () => new Response(body, { headers: { ...headers, "content-type": `${type}; charset=utf-8` } }),
        );
    }
}
