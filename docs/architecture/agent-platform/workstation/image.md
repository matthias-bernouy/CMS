# Immutable image and local tools

Implemented candidate, 2026-12-10. The recipe is
`infra/agent-platform/workstation/Dockerfile`; `prepare.ts` builds the image,
exports its filesystem, preserves ownership, emits ext4 assets and seals a receipt.
No tenant source enters that build.

## Included environment

The current recipe uses a digest-pinned Bun 1.4.5 Debian 13 base and a
checksum-verified Node 26.14.0 LTS binary. The installed tool inventory includes
Python 3, Git, Bash, GCC/build tools, ripgrep, jq, zip, TypeScript and Biome.
The receipt records exact installed package versions, recipe/assets and hashes.
Debian repositories resolve during preparation; this is not a claim of a fully
reproducible, snapshot-pinned apt build. Once admitted, rootfs bytes are immutable.

The initial offline JavaScript roots are Zod 4.6.7, YAML 2.9.1,
Linkedom 0.18.15, TypeScript 7.0.2 and Biome 2.6.4. Their frozen dependency closure
comes from the checkout's existing Bun store, bounded to 128 packages. No install
hook, registry download or workspace package executes during library preparation.

Guest commands:

```javascript
const child = Bun.spawn(["ulvia-env", "describe"], {
    stdout: "pipe", stderr: "pipe",
});
console.log(await new Response(child.stdout).text());
if (await child.exited) { throw new Error("Environment inspection failed"); }
```

Always capture child stdout/stderr; inherited stdout is the supervisor protocol
stream. Use argv arrays for untrusted arguments. The guest can execute local
programs, write `/workspace`, compile sources and run tests. There is no desktop,
inbound host server or direct network. Browser observations use its separate
Gateway capabilities.

## SDK and offline dependencies

`ulvia` exposes SDK discovery and calls through a private guest Unix socket.
The host accepts only the current execution ID. The CLI has the same current
capability rights as global `ulvia`; neither retains raw credentials.

`ulvia-env libraries` lists admitted exact packages. From a fresh `/workspace`,
`ulvia-env add name@version` creates local bindings, a manifest and an image
catalogue lock without Internet or lifecycle scripts. It refuses existing
`package.json`, `node_modules` or dependency lock instead of overwriting them.
Existing projects can reference the read-only library catalogue explicitly.
This helper is not a general package resolver or transactional package manager;
a failed project edit must be inspected before retry.

Other dependencies require a reviewed image update. Arbitrary URLs, Git clones
and registry traffic are not enabled. A future package broker needs independent
network policy, archive validation, graph/byte limits and integrity/accounting
proof before it can become available.

## Image admission and updates

Worker admission checks hashes for kernel, VMM, jailer, rootfs and disk template,
and a CPU compatibility fingerprint. Resource settings enter the image profile
digest. Every non-status RPC pins worker ID, host ID and that digest.
Callers cannot provide kernel flags, host paths or arbitrary image URLs.

Existing workspaces retain their exact worker/image association. Roll out a new
worker profile for new work and retain the old backend for its saved workspaces.
A mismatched or unavailable image refuses resume; no empty replacement or old
snapshot is silently selected. Offline disk export supports operator recovery;
there is no automatic import or migration implementation yet.

The guest root is read-only and has no writable host control mount. Its workspace
and private scratch remain untrusted. Host storage must protect plaintext active
disks and decrypted restore files, for example with encrypted operator-managed
volumes. Sealed generations and metadata use application envelope encryption;
this alone does not encrypt the live ext4 disk on the host.

Primary references: [Node 26.14.0](https://nodejs.org/en/blog/release/v26.14.0),
[Firecracker production hosts](https://github.com/firecracker-microvm/firecracker/blob/main/docs/prod-host-setup.md).
