# Ulvia HTTP SDK

The client discovers selected capability schemas and invokes their admitted HTTP
bindings with an existing personal access token. Scripts run in the agent's own
JavaScript environment. The client starts no CMS service and runs no remote code.

## Copy into your agent

After this SDK version has been published, paste:

```text
Install @cyaxis/ulvia-sdk@latest with npm --ignore-scripts in a persistent directory
outside my current project. Read and follow the installed package's SKILL.md;
keep its bundled runtime files together. Ask which site to use if several are known;
if only one is known, name it and ask for confirmation. An explicit site URL selects
that site. Test its saved connection; if its PAT is missing or rejected, open the
SDK connection form for sign-in or an existing PAT. Report network failures separately.
Never ask for passwords or PATs in chat. Report the connected site.
```

Before npm publication, supply the agent with the release's local SDK `.tgz`
path and ask it to install that archive instead. Node.js 22 or newer and local
execution on the browser's computer are required for interactive connection.

## Skill onboarding

The complete distribution can be installed as one local agent skill: SKILL.md,
README.md and bundled dist files stay together. The agent first chooses the site:
ask among several known addresses, or confirm the named address when only one is
known. An explicit user-provided URL already selects its origin. Check that site's
saved connection before opening a form. The SDK offers email/password sign-in or
an existing administrator PAT. Sign-in creates a dedicated 30-day PAT, closes its
CMS session and saves only the validated token. No passwords are saved or printed.

## Site profiles

The CLI stores one origin/PAT pair per configuration directory; it has no built-in
site list or automatic origin lookup. The skill uses this directory convention:

- Base directory: explicit `ULVIA_CLIENT_CONFIG_DIR`, otherwise `~/.config/ulvia-client`.
  Include its existing `connection.json` as a candidate, without moving it.
- Additional sites: immediate directories under `<base>/sites/`. Read only their
  `connection.json` metadata and any profile directories explicitly supplied by the
  user. Never search unrelated folders, follow symlinks or print stored credentials.
- Deduplicate candidates by canonical origin. For a chosen origin, reuse its matching
  directory. New sites use `<base>/sites/<encodeURIComponent(origin)>`; verify the
  stored origin when reusing that path. Do not overwrite another site's profile.
- An explicitly selected profile must match the requested origin; report a mismatch
  rather than replacing it. Authentication failures, unavailable sites and malformed
  configuration are different conditions. Never change credentials for a network error.
- Pass the selected absolute directory to every CLI command through
  `ULVIA_CLIENT_CONFIG_DIR` and to Node `connect({configDirectory})`. Keep the original
  base directory in task context; this per-command override does not redefine it.

## Install and connect

The distributable package is `@cyaxis/ulvia-sdk`; its executable is `ulvia-client`.
Versioned distributions use the same release version as the CMS and include
this README and `SKILL.md` for agents. The release pipeline publishes the package
to npm; local builds also produce an installable tarball. Install a published
version with the package manager available in your JavaScript environment.
Scripts use the host's sandbox. Plugin archives are included under `plugins/`;
the plugin bundles the SDK and keeps connection credentials outside its files.

The agent runs browser connection for interactive setup. The helper and browser
must run on the same machine; the local link does not work from a remote sandbox.
The form displays the exact target site and defaults to administrator sign-in;
an existing PAT is also accepted. Open it through the Node adapter:

```js
import { connectForm, connect } from "@cyaxis/ulvia-sdk/node";
const form = await connectForm({ origin: "https://example.com" });
console.log({ connectionUrl: form.connectionUrl, browserOpened: form.browserOpened });
const result = await form.completion;
if (!result.connected) {
    throw new Error("Connection not completed");
}
const client = await connect({ configDirectory: form.configDirectory });
```

The returned handle contains no credentials. `close()` abandons the form.
Without an explicit directory, it reuses a matching default profile or selects the
origin's directory under `<base>/sites/`. The agent still confirms the target site.
CLI `ulvia-client connect <origin> --browser` delegates to this same API.

The loopback-only form expires after five minutes or five failed attempts. It
accepts one connection attempt at a time and refuses foreign origins and hosts.
The user authorizes the dedicated PAT before submitting sign-in; passwords/cookies
stay in memory. Failed setup attempts revoke known newly created tokens when the
site remains reachable. Abrupt termination or an uncertain create response can
leave a token until revocation or its 30-day expiry. Existing user PATs are not revoked. Cancel or failed authentication preserves
the saved connection. A successful connection replaces this profile explicitly.
The helper opens the browser and also returns a fallback link if opening fails.
It closes after completion. Credentials are stored in a private local file, not
an OS keychain; code running with the same filesystem access can read that file.

For explicit automation, an existing administrator account PAT can use stdin:

```sh
ulvia-client connect https://example.com --token-stdin
ulvia-client status
ulvia-client capabilities search "page"
ulvia-client capabilities describe ulvia/cms.content pages.get
ulvia-client docs search "create and publish a page"
ulvia-client skill
```

Finish stdin after entering the token. Never put tokens in command arguments.
Configuration uses a private file under `~/.config/ulvia-client`, overridable by
`ULVIA_CLIENT_CONFIG_DIR`. `disconnect` removes local credentials; revocation is
an independent server operation. Each request resolves credentials again.
HTTPS is required except for loopback development origins. Redirects are refused.

## Compose calls in JavaScript

```js
import { connect } from "@cyaxis/ulvia-sdk/node";

const client = await connect();
const pageRead = await client.describe("ulvia/cms.content", "pages.get");
const page = await client.invoke(pageRead, { id: pageId });
console.log({ title: page.title, revision: page.revision });
```

`pageId` is an application input in this example. `connect()` uses the same private
connection as the CLI. For hosts with injected credentials, import `UlviaClient`
from the root and pass `{origin, token: async () => loadExistingPat()}`. Discover
actual signatures before writing code. `call(contractId, capabilityId, input)`
reuses a private schema plan within one client (32 entries, 256 KiB, 60 seconds;
at most 16 pending loads). Cache keys include a credential fingerprint. Invocation failures clear plans; caller cancellation preserves reusable plans, and `clearSchemaCache()` clears them explicitly. `describe` and
`help` always retrieve fresh metadata; `help` returns a compact signature.
`describe` plus `invoke` also supports explicit plan reuse. Descriptions grant no authority: the server rechecks every call.
There are no automatic command retries. Supply `idempotencyKey` explicitly for
keyed commands and preserve it when resolving an uncertain outcome.

`search(query)` returns five compact matches (identity and at most 240 description
characters), plus a cursor. Use `help` for the chosen input signature; `describe`
returns its complete definition. `discover` returns a full bounded metadata page with `nextCursor`. Follow cursors to inspect
later results; selection or filter changes invalidate cursors. No catalogue or
authorization result is retained in an unbounded client cache.
`searchDocumentation` and `readDocumentation` call the instance's selected
Installations documentation capabilities. Read guide slices until `nextOffset`
is null. Guides and capability definitions remain server-owned release data.

`download(description, input)` returns the actual HTTP Response; consume or
cancel its body. Set an appropriate byte bound in the consuming application.
Binary input uses `CallOptions.binary` with a Blob, alongside ordinary inputs.
CLI downloads require a new output file, have a 64 MiB ceiling and clean up an
interrupted partial file. Capture images must actually be opened by the agent;
a successful HTTP response alone is not visual verification.

The CLI accepts ordinary input objects through `--input-file`.
`--help` describes the command syntax. Errors preserve server codes and request
IDs, including non-JSON HTTP error responses; a refused request is not successful completion. Long operations return
handles: discover the selected operation-status capability and poll with a bound.

`search(query, { includeInput: true })` returns three matches by default, with input
schemas up to 8 KiB each, compact output shapes and behavior. Output previews retain
field names, scalar types and small enums; truncation is explicit. Schema-aware
search also recognizes query operations returning an items array as list candidates. Preserve the option when following its cursor. If
`inputSchemaOmitted` is true, use exact `help()` for the complete input.

`collectPages(fetchPage, options?)` collects `{items,nextCursor}` pages. Defaults:
100 pages, 1000 items, 8 MiB serialized item data. Options `maxPages`, `maxItems`,
`maxBytes` and `signal` can narrow those bounds (hard maxima: 1000 pages, 10000
items, 64 MiB). Adapt non-cursor APIs explicitly rather than guessing their protocol.

`mapLimit(items, asyncMapper, {concurrency?,signal?})` defaults to eight workers,
with at most 16 and 10000 items. It preserves input order. On failure it stops
scheduling and waits for active callbacks before rejecting with an AggregateError.
Completed mutations are not rolled back; inspect state before continuing. Pass a
signal to your own HTTP calls when cancellation of active requests is needed.

Node `connect({schemaCache:true})` optionally persists private request plans in the
connection directory. Every connection first checks the current catalogue fingerprint.
The cache is scoped to origin, credential fingerprint and catalogue fingerprint,
with at most 32 entries, 256 KiB and 60 seconds from the original metadata load.
It stores no PAT or business output. Concurrent writers can lose cached entries,
which causes fresh metadata reads rather than lost business state. Logout removes
the file; failed server invocations clear plans without replaying commands. Disk caching
is opt-in and may add overhead for short, single-process tasks.

Cancellation in `call(..., {signal})` covers schema discovery and invocation.
Callers sharing one pending schema load can cancel independently; transport is
aborted when its last waiting caller cancels. An abandoned load keeps its pending
slot until it settles and cannot populate either schema cache.
