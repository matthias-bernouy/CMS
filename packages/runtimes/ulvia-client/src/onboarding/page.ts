function escapeHtml(value: string): string {
    return value.replace(
        /[&<>"']/gu,
        (character) =>
            ({
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#39;",
            })[character]!,
    );
}

export function connectionPage(
    origin: string,
    path: string,
    message = "",
    state: "form" | "connected" | "closed" = "form",
    mode: "password" | "token" = "password",
): string {
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Connect to Ulvia</title>
<style>
:root { color-scheme: light dark; font-family: system-ui, sans-serif; background: #f5f5fb; color: #202034; }
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; }
main { width: 100%; max-width: 460px; padding: 36px; border: 1px solid #e4e4ef; border-radius: 24px; background: white; }
.mark { display: grid; place-items: center; width: 52px; height: 52px; background: #4f46e5; color: white; border-radius: 15px; font-size: 32px; font-weight: 700; }
h1 { margin: 24px 0 12px; font-size: 26px; letter-spacing: -0.7px; }
p { line-height: 1.6; color: #606078; }
.site { display: block; padding: 12px 14px; background: #f5f5fb; border-radius: 10px; overflow-wrap: anywhere; color: inherit; }
label { display: block; margin-top: 20px; font-weight: 600; }
details { margin-top: 24px; }
summary { cursor: pointer; font-weight: 600; }
input { width: 100%; margin-top: 9px; border: 1px solid #aaaabd; border-radius: 10px; padding: 13px; font: inherit; background: transparent; color: inherit; }
input:focus-visible, button:focus-visible { outline: 3px solid #aaa5fa; outline-offset: 3px; }
button { width: 100%; padding: 13px; margin-top: 20px; border: 0; border-radius: 10px; font: inherit; font-weight: 600; background: #4f46e5; color: white; cursor: pointer; }
.secondary { margin-top: 8px; background: transparent; color: #606078; }
.notice { padding: 12px 14px; border-radius: 10px; background: #f5f5fb; color: #33334b; }
.hint { font-size: 13px; margin-bottom: 0; }
@media (prefers-color-scheme: dark) {
    :root { background: #15151d; color: #ededfa; }
    main { background: #20202b; border-color: #363646; }
    p, .secondary { color: #b6b6cc; }
    .site, .notice { background: #2b2b3b; color: inherit; }
}
</style>
</head>
<body><main>
<div class="mark" aria-hidden="true">U</div>
<h1>${state === "connected" ? "You're all set" : state === "closed" ? "Connection closed" : "Connect to Ulvia"}</h1>
<p>${state !== "form" ? "You can close this tab and return to your assistant." : "One connection. Your assistant takes care of the rest."}</p>
<strong class="site">${escapeHtml(origin)}</strong>
${message ? `<p class="notice" role="status">${escapeHtml(message)}</p>` : ""}
${
    state !== "form"
        ? ""
        : `<form method="post" action="${escapeHtml(path)}" aria-label="Sign in">
<input type="hidden" name="session" value="${escapeHtml(path.slice(1))}">
<input type="hidden" name="mode" value="password">
<label for="email">Email</label>
<input id="email" name="email" type="email" required maxlength="320" autocomplete="username" autofocus>
<label for="password">Password</label>
<input id="password" name="password" type="password" required maxlength="4096" autocomplete="current-password" aria-describedby="login-hint">
<p id="login-hint" class="hint">Signing in creates a dedicated access token for this assistant, with your administrator permissions, valid for 30 days. Your password is never saved or added to your conversation.</p>
<button type="submit">Sign in and connect</button>
<button class="secondary" type="submit" formaction="${escapeHtml(path)}/cancel" formnovalidate>Cancel</button>
</form>
<details${mode === "token" ? " open" : ""}>
<summary>Use a personal access token instead</summary>
<form method="post" action="${escapeHtml(path)}" autocomplete="off" aria-label="Token connection">
<input type="hidden" name="session" value="${escapeHtml(path.slice(1))}">
<input type="hidden" name="mode" value="token">
<label for="token">Personal access token</label>
<input id="token" name="token" type="password" required maxlength="47" autocomplete="off" spellcheck="false" aria-describedby="hint">
<button type="submit">Connect</button>
<button class="secondary" type="submit" formaction="${escapeHtml(path)}/cancel" formnovalidate>Cancel</button>
<p id="hint" class="hint">Paste an existing administrator token for this site. It won't be added to your conversation.</p>
</form>
</details>
<p class="hint">This local connection page expires after five minutes.</p>`
}
</main></body></html>`;
}
