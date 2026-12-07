# Ulvia

An Ulvia OpenAI/Codex plugin containing one skill and its bundled JavaScript SDK.
It has no MCP server, app dependency, hosted execution endpoint or saved credentials.

Install the plugin, then run its setup or activate the Ulvia skill. If no saved
connection exists, the skill asks for the site's origin and opens a local browser form. Paste an
administrator PAT in that form and click Connect; no terminal command or secret
in the conversation is required. The helper validates access before saving a
private profile. Later invocations reuse that profile.

This package requires a local executor with Node.js 22 or newer and network access
to the chosen site. Its local-executor declaration also permits localhost test sites
on the same machine. The SDK and CLI are bundled under skills/ulvia/dist; no project
folder or global npm installation is required.

Configuration belongs outside the plugin at ~/.config/ulvia-client, or the user's
explicit ULVIA_CLIENT_CONFIG_DIR. Credentials are not part of this archive and
plugin updates do not replace the connection. Source instructions and SDK details
are in skills/ulvia/SKILL.md and skills/ulvia/README.md.
