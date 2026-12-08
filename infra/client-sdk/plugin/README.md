# Ulvia

An Ulvia OpenAI/Codex plugin containing one skill and its bundled JavaScript SDK.
It has no MCP server, app dependency, hosted execution endpoint or saved credentials.

Install the plugin, then run its setup or activate the Ulvia skill. The agent asks
which site to use, or confirms the single known address. It reuses that site's
valid connection or opens the SDK-owned local form. Sign in with an administrator
email/password to authorize a dedicated 30-day PAT, or use an existing PAT. Secrets
stay out of the conversation; only the validated token is saved in a private profile.

This package requires a local executor with Node.js 22 or newer and network access
to the chosen site. Its local-executor declaration also permits localhost test sites
on the same machine. The SDK and CLI are bundled under skills/ulvia/dist; no project
folder or global npm installation is required.

Configuration belongs outside the plugin at ~/.config/ulvia-client, or the user's
explicit ULVIA_CLIENT_CONFIG_DIR. Credentials are not part of this archive and
plugin updates do not replace the connection. Source instructions and SDK details
are in skills/ulvia/SKILL.md and skills/ulvia/README.md.
