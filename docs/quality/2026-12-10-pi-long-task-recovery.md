# Pi long-task recovery trial — 2026-12-10

Status at 20:36 UTC: **in progress, not production validation**. The requested
six-page reproduction has not been achieved. This report records recovery
observations and must not be used as evidence that the site is complete.

## Exact local scope

Worktree: `/home/matthias/.codex/worktrees/instance-agent-lab/CmsCore`, branch
`codex/instance-agent-lab`. Only the Pi fixture at
`http://agent-pi.localhost:18800` is used for the reproduction. Existing visual
fixture Pages and the two Pi proof Pages were preserved. Model execution still
uses the Codex development adapter with `gpt-6-sol`, not a validated free-model
production endpoint.

Conversation: `b1c111ca-40ca-4ba4-8c42-385658b639da`. The first long run,
`1eb5cb33-5fb6-4a30-8a54-27d208c5a3ac`, was interrupted at model step 36. It had
created one empty representative draft,
`01a26181-1238-7781-a89a-05627a9686e4`, at `/aelf-long/prix-litteraire`.
The continuation is `d8e78347-aea1-4069-91e8-4a8b31839e5b` in the same conversation.
At the timestamp above it had independently reread that draft and claimed the
`aelf-local` Registry namespace. This is preparatory progress, not six saved Pages.

## Verified incidents and recovery

The host restarted around 19:52 UTC. The native Provider/proxy and workspace
worker were absent, and the fixture Mongo container was stopped. Startup reused
the existing configuration, data, encryption keys and pinned workstation image.
The local application now reopens configured local Unix workspace workers before
the Provider. Remote nodes keep separate lifecycle ownership.

The first pending model request was
`06ddfe62-9c1b-8b79-a3f5-facdf0131c5b`. Its local worker predates the new OS boot.
An operator recovery preserved the uncertain job, charged its full admitted token
ceiling and wrote an encrypted Pi retirement receipt. It did not synthesize an
answer or execute a tool. The workspace was cold-recovered from its latest disk:
files survived; in-memory JavaScript state did not. The agent subsequently read
its original manifest, guides and reference files.

A second model request, `df8fc1de-1794-8783-aa85-02ada3b1dfb4`, failed after local
process exit 1. Its job became uncertain after adapter cleanup. The detailed
original upstream error was not retained, so its root cause is not established.
An explicitly authorized exact inference-only probe succeeded; its response was
not executed. A simple synthetic model request also succeeded.

New local adapter failures record bounded diagnostic categories and a separate
model request ID. Only trusted proof of local process termination permits
conservative token charging and compute release. Eligible transient inference
failures can resume the same task, with at most three retirements without another
confirmed tool result. Remote/generic unknown jobs, authentication failures,
cancellation and uncertain CMS commands do not receive that continuation.

Recovery uses the exact Pi pending ID, not the legacy host model-step ID. Its
journal receipt makes the Pi-write/checkpoint-write gap repeatable without a
second charge or tool replay. Malformed older sessions fail independently and
are not backfilled. A workspace refusal before code submission leaves an explicit
refused tool receipt so a subsequent user turn can continue safely.

## Evidence available

- `artifacts/agent-system/pi/long-task/`: exact tracked run metadata, current
  conversation, operator recovery receipts, retained uncertain jobs and observer.
- `artifacts/agent-lab/validation/resume-focused.log`: 58 focused tests passed,
  two conditional skips, 760 assertions at the latest targeted run.
- `artifacts/agent-lab/validation/resume-context.log`: actual Pi SDK regression,
  30 scripted execution steps, two summaries, maximum 68,260 prompt characters.
  Scripted tools are not evidence of site creation.
- `artifacts/agent-lab/validation/resume-pi-mongo.log`: encrypted owner/instance
  isolation, CAS and pin refusal passed on Mongo, ten assertions.
- `artifacts/agent-lab/validation/resume-ui.log`: actual login and UI rendering,
  Working at step 21, active retained workspace, no page JavaScript errors.
- `artifacts/agent-system/pi/long-task/reference-evidence/manifest.json`: twelve
  independent desktop/mobile reference captures, all HTTP 200. These references
  were not injected into the agent workspace and do not prove agent inspection.

The static check passed ten stages before the final context/UI refinements.
The full verification started while implementation was still changing and is
not a clean final-source gate: it reported two recovery-test failures against
previously loaded code and one source-archive capture failure. The archive failure
still needs an isolated unchanged-source rerun; its cause is not established.
Final verification must be rerun against frozen sources before handoff.

## Remaining acceptance evidence

The agent must create/install its reusable resources, produce all six native CMS
Pages, preserve editable content, link all routes, and actually render them at
1440 and 390 pixels. Independent Page readback, navigation checks and visual
comparison against the captured references remain required. Repeated discovery
and large schema/manual outputs are still a real trial-quality problem. No claim
of production readiness or completed reproduction is made.

At 20:41 UTC, the native agent had published and installed
`aelf-local/aelf-long@1.0.0` with one reusable layout Bloc and one example.
`list-installed-collections` and `pages.editor-catalogue` confirmed installation.
The release had zero packaged assets and zero theme tokens. Six final Page
readbacks and visual checks were still outstanding. Image transfer from external
reference assets into editable CMS media needs particular attention: reference
DOM observations and model image attachments are not a workspace binary-upload
workflow, and removing refused images cannot establish reproduction fidelity.

At 20:46 UTC, independent `pages.list` plus eight `pages.get` reads confirmed all
six nonempty native drafts and unchanged revisions for both Pi proof Pages.
`independent-pages.json` retains their actual editable markup. Native Content
captures subsequently rendered the drafts without diagnostic errors. Inspection
of the homepage capture shows a generic text layout with no requested hero,
photographs, green sections or article-card grid. This directly contradicts
visual-fidelity acceptance despite route/data completeness. The six-page target
therefore remains unfinished. These captures are under `target-evidence/`.

At 20:53 UTC, a separate public-browser journey clicked all six routes at both
1440 and 390 pixels. All twelve navigations passed, with no horizontal overflow
or JavaScript page errors. Every rendered Page still had zero images. The first
attempt exposed a local proxy bug: automatic upstream decompression retained the
original gzip header. The proxy now forwards encoded bytes with
`decompress: false`. Its real two-hop gzip/identity regression passed (six
assertions), and public navigation passed after reloading only the proxy.
The Provider, workspace worker and active agent were not restarted for this fix.

The archive-integrity failure also passed its isolated unchanged-source rerun:
two tests, eighteen assertions. This does not erase the earlier full verification
failure or replace a final-source full verification run.
