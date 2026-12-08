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

## Choose the site before connecting

At the start of a task, identify known sites from the user's request, conversation
and saved Ulvia profiles. Inspect only the profile locations described under
[Site profiles in README.md](README.md#site-profiles). Read profile metadata in
local code and emit only origins and profile directories; never print, `cat` or
include a saved connection file or PAT in the conversation.

- If the user supplies a site URL, use its canonical origin and name it explicitly:
  **"Je vais utiliser https://example.com."** This explicit choice is sufficient;
  do not ask the user to confirm the same choice again.
- Otherwise, if several sites are known, list their exact addresses and ask
  **"Quel site Ulvia souhaitez-vous utiliser ?"** Wait for the choice; do not
  silently use the default or most recent connection.
- If exactly one site is known, name it and ask
  **"Souhaitez-vous utiliser le site https://example.com ?"** Wait for confirmation.
- If no site is known, ask **"Quelle est l'adresse de votre site Ulvia ?"**

Follow the user's language. Resolve a supplied page URL to its origin, requiring
HTTPS except for loopback development sites. Do not invent an address or inspect
unrelated credentials. Keep the chosen origin and profile directory in task context;
only ask again if the user changes sites or the target becomes ambiguous.

## Reuse or configure the chosen site's connection

1. Find a saved profile whose origin exactly matches the chosen site, even when
   the user supplied its URL directly. Follow README's site-profile convention for
   new sites. A successful status check for another origin does not select that site.
2. For a matching saved profile, run:
   `ULVIA_CLIENT_CONFIG_DIR="<selected-profile-directory>" node "<skill-directory>/dist/cli.js" status`.
   This tests access to the selected site's capability catalogue. On success, reuse
   it without asking for the PAT or opening a new form. `status` currently returns
   `connected: true` without the origin; identify the origin from profile metadata.
3. If no matching profile exists, or its PAT is explicitly rejected or expired, use
   the SDK-owned form from the bundled Node adapter:

   ```js
   const { connectForm } = await import("<skill-directory>/dist/node.js");
   const form = await connectForm({ origin: "<chosen-origin>", configDirectory: "<selected-profile-directory>" });
   console.log({ connectionUrl: form.connectionUrl, browserOpened: form.browserOpened });
   const result = await form.completion;
   ```

   Tell the user the exact site. The page offers email/password sign-in by default
   and an existing administrator PAT as an alternative. Sign-in explicitly creates
   a dedicated 30-day PAT; the password is never persisted. Neither method sends
   secrets to the conversation. Show `connectionUrl` as a clickable link if browser
   opening fails, and keep the script alive while the user completes the form.
   Do not inspect, screenshot or automate the form while they enter credentials.
   The form expires after five minutes. Call `form.close()` if abandoning setup.
   CLI `connect <origin> --browser` uses the same SDK form when shell execution is
   more convenient; the agent must not build its own form or login/PAT exchange.
4. Continue only after `connected: true` for the chosen origin. Cancellation,
   expiry or refusal is not a successful connection. Do not automatically reopen
   a cancelled or expired form. Failed attempts preserve the saved profile.
   Report malformed/inaccessible configuration and network failures;
   do not overwrite a profile or request another PAT merely because a site is down.

Use the selected directory for every CLI call and Node `connect({configDirectory})`;
never replace another site's profile or forward its credentials to the chosen site.
The browser helper must run on the same computer as the user's browser. For a
remote-only executor, explain that limitation; do not provide an unusable local
link or request a PAT in chat. Explicit automation with an authorized same-origin
private credential file can use `--token-stdin`; never put tokens in arguments/output.
Connection alone does not authorize content changes. If the user only activates
the skill, report readiness with the exact site address and ask what to do there.

## Discover and execute

Use the Node adapter from the bundle with an absolute file path:

```js
const { connect } = await import("<skill-directory>/dist/node.js");
const client = await connect({ configDirectory: "<selected-profile-directory>" });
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
After context compaction, retain the chosen origin, profile directory and installed
package path; reread this skill if its instructions are no longer available.
