# Install Ulvia in an existing agent

Use an agent with local JavaScript execution, Node.js 22 or newer, npm and network
access to the selected Ulvia site. The browser connection helper must run on the
same computer as the user's browser. A remote-only executor cannot open that
local connection form for the user.

The SDK-owned form with both sign-in and PAT modes is prepared for 1.0.28.
Until that package is published, use the local SDK archive described below.
The already published 1.0.27 package is unchanged.

## Copy into the agent conversation

```text
Install @cyaxis/ulvia-sdk@1.0.28 in a persistent directory dedicated to Ulvia,
without modifying the current project's dependencies. Use npm with --ignore-scripts.
Then read and follow the installed package's SKILL.md, resolving its directory
from the actual installed path. Use the SDK and CLI bundled beside that file.

If several sites are known, ask which to use and list their addresses. If only one
is known, name it and ask for confirmation. An explicit URL from me selects that
site. If none is known, ask for my site's address. Look up that site's saved profile
and test it. If its PAT is missing or rejected, open the SDK browser form for
email/password sign-in or an existing PAT. Report network failures separately.
Keep different sites in separate profiles. Never ask for passwords or PATs in chat.
If local execution or browser onboarding is unavailable, explain the limitation
and stop setup.
After connecting, name the exact site and ask what I want to do there.
```

This text installs and activates the packaged skill; copying only SKILL.md would
omit its bundled runtime. No plugin directory listing or MCP server is needed.
The requested version must first have been published to npm. A missing version
is not permission to install another package or silently choose another version.

## Before npm publication

Supply the agent with the absolute path to the release SDK tarball, then replace
the first line with:

```text
Install the Ulvia SDK from the local .tgz file at <absolute-sdk-archive-path> in a
persistent directory dedicated to Ulvia. Use npm with --ignore-scripts, then read
and follow node_modules/@cyaxis/ulvia-sdk/SKILL.md under that directory.
```

The versioned build produces
`artifacts/distributions/1.0.28/sdk/cyaxis-ulvia-sdk-1.0.28.tgz`.
The placeholder must be replaced with a real, accessible absolute file path.
Do not send a PAT or saved connection file with the archive.

## Installation mechanics

For example, the agent can choose a private persistent directory outside the
current project and run:

```sh
mkdir -p "$HOME/.local/share/ulvia-agent"
npm install --prefix "$HOME/.local/share/ulvia-agent" --ignore-scripts --no-audit --no-fund @cyaxis/ulvia-sdk@1.0.28
cat "$HOME/.local/share/ulvia-agent/node_modules/@cyaxis/ulvia-sdk/SKILL.md"
```

Before publication, use the absolute local tarball path instead of the npm
coordinate. Read the resulting SKILL.md in full; do not assume the runtime is
beside this repository document. Installation alone does not connect to a site
or authorize content changes. The skill owns discovery, PAT handling, credential
reuse and result verification.

The connection is stored separately from the package under
`~/.config/ulvia-client`, unless the user explicitly selects another profile.
After context compaction, retain the installed package path and reread SKILL.md
when its instructions are no longer available.
