---
name: ulvia
description: Connect to an Ulvia site, discover its capabilities and documentation, and manage its content, files or collections using the SDK.
---

# Work with Ulvia

Requires JavaScript execution and network access to the site. The installed skill
bundle contains the SDK: `dist/cli.js` and `dist/node.js` are beside this file.
Resolve `<skill-directory>` from this skill's actual path. Use the bundled runtime
without requiring a project directory or a global npm installation. If the current
project already installs `@cyaxis/ulvia-sdk`, its normal imports are also available.

## Connect when needed

1. Run `node "<skill-directory>/dist/cli.js" status`. This checks the saved profile
   and tests access to the site's capability catalogue. Use the existing connection
   when it succeeds; do not ask for its address or PAT again.
2. If no profile exists, ask only **"Quelle est l'adresse de votre site Ulvia ?"**
   and wait for the answer. Follow the user's language. Use the HTTPS origin;
   loopback development sites can use HTTP. Do not invent an address or inspect
   unrelated credentials. A request to change sites supplies a new target explicitly.
3. Once the site is known, run
   `node "<skill-directory>/dist/cli.js" connect <origin> --browser`.
   Tell the user a connection page is opening and to paste their administrator PAT
   there. The user must not run a command or paste the PAT into chat. The helper
   opens the browser; if opening fails, present its `connectionUrl` as a clickable
   link. Keep the command running while the user completes the form. It expires
   after five minutes and returns only the connection result. Do not inspect,
   screenshot or automate the token form while the user enters their secret.
4. Confirm the origin only after the command reports `connected: true`, then
   continue the task. Cancellation, expiry or refusal is not a successful connection.
   Start another form only if the user still wants to connect. The form validates
   access before saving; failed attempts preserve the previous connection.

The browser flow requires the helper and the user's browser on the same machine.
If execution is remote, explain that limitation; do not ask for a PAT in chat.
For explicit automation with a user-supplied same-origin private credential file,
`connect <origin> --token-stdin` remains available. Extract its token programmatically
without displaying it; never put tokens in arguments, output or conversation.

The default private profile is `~/.config/ulvia-client/connection.json`.
`ULVIA_CLIENT_CONFIG_DIR` or Node `connect({configDirectory})` selects a separate
profile. Do not replace an explicitly selected profile with another site's data.
For an expired/revoked PAT, reopen the browser form for the saved site. For a network
failure, report the connectivity issue rather than treating it as invalid credentials.
Report malformed or inaccessible local configuration instead of silently overwriting it.
Connection alone does not authorize unrelated content mutations. If the user only
activated the skill, report readiness and ask what they want to do on the site.

## Discover and execute

Use the Node adapter from the bundle with an absolute file path:

```js
const { connect } = await import("<skill-directory>/dist/node.js");
const client = await connect();
console.log(JSON.stringify(await client.search("read page", { includeInput: true })));
```

Search by task with `{ includeInput: true }` to get three matches with input
signatures, behavior and compact output shapes in one step. Refine the query before
paging through many discovery candidates. Business lists still require complete
pagination. Use declared output fields. If a shape is omitted or marked `truncated`,
inspect `client.help`, the full `client.describe`, or an actual sample before
computing results. Then use `client.call(contractId, capabilityId, input, options?)`.
Inputs are plain JSON. Reuse one client inside a script: calls share bounded schema
plans, while the server checks authorization every time.

For unfamiliar work, `client.searchDocumentation({query})` returns guide references.
Use `client.readDocumentation({reference, offset: 0})`; follow `nextOffset` until
null. The site's selected-release guide defines valid content and workflow rules.
Use `client.describe` for full definitions when compact help is insufficient.

Keep loops, pagination and transformations in code; print focused results.
Preserve revisions and idempotency keys, handle declared errors, and read back
changes. Never blindly replay an uncertain command. Open capture images when
visual verification is required. Report refusals and incomplete operations accurately.

[README.md](README.md) covers PAT connection, advanced API and binary I/O.
After context compaction, retain the installed package path and reread this skill
if its instructions are no longer available.
