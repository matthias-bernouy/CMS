# Ulvia HTTP SDK

The client discovers selected capability schemas and invokes their admitted HTTP
bindings with an existing personal access token. Scripts run in the agent's own
JavaScript environment. The client starts no CMS service and runs no remote code.

## Copy into your agent

After this SDK version has been published, paste:

```text
Install @cyaxis/ulvia-sdk@latest with npm --ignore-scripts in a persistent directory
outside my current project. Read and follow the installed package's SKILL.md;
keep its bundled runtime files together. Reuse an existing valid connection,
or ask for my Ulvia site's address and open the local browser form for my PAT.
Never ask for the PAT in chat. Report readiness after connection succeeds.
```

Before npm publication, supply the agent with the release's local SDK `.tgz`
path and ask it to install that archive instead. Node.js 22 or newer and local
execution on the browser's computer are required for interactive connection.

## Skill onboarding

The complete distribution can be installed as one local agent skill: SKILL.md,
README.md and the bundled dist files stay together. The skill first runs the
bundled CLI status command. With no saved profile it asks for the site address,
then opens a local browser form for an administrator PAT. The user pastes the
token there, never in the conversation or a terminal. The helper validates and
saves the connection, and reuses it on later invocations. No project folder
or global npm installation is required for this bundled-skill mode.

The default connection is one origin/PAT pair under ~/.config/ulvia-client.
An explicit ULVIA_CLIENT_CONFIG_DIR or Node configDirectory selects another profile.
A supplied saved profile must match the requested origin; never forward its token
to another site. Missing credentials, rejected credentials and network failures
are distinct onboarding conditions. Tokens are never printed or passed as arguments.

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
The form displays the exact target site and accepts an existing administrator PAT:

```sh
ulvia-client connect https://example.com --browser
```

The loopback-only form expires after five minutes or five failed attempts. It
accepts one connection attempt at a time, refuses foreign origins and hosts, and
never returns the token to the agent. Cancel or failed authentication preserves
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
