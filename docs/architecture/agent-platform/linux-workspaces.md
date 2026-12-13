# Linux workspace execution

The current candidate replaces the dedicated `ulvia/browser` executable contract
with browser automation inside the persistent Sandbox workstation. Agents discover
CMS operations through the normal SDK and use Playwright directly for browsing.
They may install task dependencies with npm, pip and guest sudo apt. The selected
model remains a runtime adapter; the local acceptance instance uses Pi with Astra.

The immutable guest base and the host's network policy remain outside the guest's
control. A private disk overlay stores system changes and dependencies. Public
HTTPS goes through a host-owned per-VM proxy; the guest has no external NIC.
Private/LAN/metadata addresses, IPv6 and the worker host's own interface addresses
are refused. VM-local preview servers are available. CMS rendering still uses
Content's authorized capture API; generic egress grants no private CMS ingress.

Workspace PNGs reach the model through `ulvia.attachFile`. Their bytes and metadata
are retained in private diagnostic evidence, with unverified source captions.
Host-generated Content captures keep their page/revision/viewport provenance.
Trace logs carry identifiers and timing; they do not replace conversation storage.

Saving a multi-GiB disk and memory requires the same operational budget for RPC,
automatic idle saving and graceful shutdown. The worker uses five minutes per
operation. Local fixture relays must outlive admitted Gateway request deadlines.
These are operation bounds, separate from a durable agent task's unlimited total
duration and tracked token/step usage.

A Provider manifest update also invalidates the previously reviewed delegation
authority, even when selected contract bytes stay identical. System provisioning
must rebuild that authority through normal selection validation. Gateway refusal
of a stale plan is correct; do not extend credentials or bypass its checks.

The candidate is tested on a separate local instance. Existing instances selecting
the retired Browser contract are preserved and need an explicit migration plan:
normal system review deliberately refuses silently dropping an enabled family.
Historical contract bytes and old accounting names remain readable without
advertising executable Browser support. Existing workspace images are not silently
converted; image transitions and memory-loss recovery remain explicit operations.

See [the implementation and validation guide](../../development/agent-linux-workspace.md)
for current versions, limits and reproducible native journeys. Earlier Browser
planning documents in this directory describe the superseded design.
