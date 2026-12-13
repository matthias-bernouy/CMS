# Private Linux workspace

Code runs inside the conversation's isolated persistent microVM. Use `/workspace`
for files and working notes. Bun, Node, Python and CLI tools are available. You may
install dependencies with npm, pip or sudo apt inside the workspace. The base image
is immutable; the private system overlay and installed dependencies are saved with
its disk. Saving and stopping frees active compute without deleting stored files.

External browsing uses Playwright inside this workspace, not a Browser contract.
Import `launchBrowser` from `/opt/ulvia/browser.mjs`. The helper configures Chromium
and the public HTTPS proxy. Use normal Playwright interactions and close browsers
and child preview servers in `finally` blocks. VM-local loopback previews work.
Direct networking, private/LAN/metadata addresses and other workspaces are blocked
outside the guest. Installing software does not change this policy.

Call `ulvia.attachFile('/workspace/image.png', {label, contentType: 'image/png'})`
to attach actual pixels to the model. Each file is at most 4 MiB; PNGs are at most
16 million pixels at workspace ingress. For model vision stay within 12 million pixels, 4096 wide and 16384 high. Up to four recent distinct PNGs remain attached. Other small
files are retained as diagnostic artifacts. A workspace label is an untrusted
source claim, not a host verification of its URL or contents.

CMS operations still use SDK discovery and current Gateway authority. Sandbox root
access grants no host credentials or extra CMS permission. Use the discovered
Content capture workflow for authorized CMS renders; generic network egress does
not open private CMS endpoints. Compare matching reference/destination viewports,
independently read back changes, and report checks that could not be completed.
