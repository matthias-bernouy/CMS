# Local conversational Agent Studio — 2026-12-10

This review describes the uncommitted `codex/instance-agent-lab` worktree. It is
local test evidence, not a published distribution or production approval.

## Installed application

`http://agent-visual.localhost:18800/.cms/agents` uses the real CMS Access session,
Provider `2.7.0` and `ulvia/agents@1.2.0`. The reviewed instance transition changed
only the Agents contract pin; other instances and installed collections remain
unchanged. The existing private conversations were retained.

The first approved layout is mounted in CMS Edge: conversation history, messages,
expandable actual tool activity, and a right column for run status, elapsed time,
model identity, token accounting and private workspace controls. Timing and limits
come from retained execution events. Missing historical measurements and unmetered
cost are explicit. There is no simulated run data in this application.

Message formatting builds text/code/list DOM nodes. It does not interpret HTML,
create executable attachments or activate model-provided links. Assets retain the
private no-store and restrictive CSP policy. Metadata polls preserve inspected
scroll position and expanded tool details.

## Authority

Omitting `grants` in Agents 1.2 retains an explicit user-rights scope. SDK calls
still use fresh Gateway delegation with current actor, authorization revision,
instance, selected installation and manifest checks. The model receives no host
credential. Machine-only APIs remain subject to their own domain guards.

Explicit grants remain available to API clients as narrower task constraints;
`[]` retains restricted execution. Agents 1.1 and cms.agents retain their previous
default restrictions. Their archived delegation policies are explicit and cannot
inherit the current executor's broader policy.

Only audited Browser refusals are recoverable by the runtime. Unknown transport
outcomes and business command errors remain conservative and fence later SDK
calls. A refusal does not establish that no side effects occurred: current state
must be inspected. Delegated binary attachment awaits transfer before closing its
Gateway ticket.

## Native acceptance evidence

Private logs are under `artifacts/agent-lab/validation/`; detailed transcripts,
proof records and screenshots are under `artifacts/agent-system/visual/`.

- `studio-native-corrected.log`: real model, the existing conversation workspace,
  restored JavaScript value `83`, independent read of the saved synthetic file,
  Browser navigation, actual PNG pixels attached to the model, session cleanup,
  Save and stop, and reload. The corrected Browser task completed in six steps.
- `studio-mutation-readback.log`: the real agent edited only the description of
  an explicitly identified synthetic draft without a manual grant. Independent
  reads verified the description, other core fields and an untouched sentinel.
  Both synthetic Pages were then deleted through ordinary Content APIs. The
  initial verifier incorrectly compared the create and enriched read DTOs; its
  correction did not replay the already completed model run.
- `studio-ui-final.log`: responsive widths 320–1440, history toggle, starter
  prompt, no permission checkboxes and no browser errors. HTML/script-looking
  message text remained inert while headings, code and lists rendered.
- `studio-final-audit.log`: Pages, collections and other instances matched the
  pre-test inventory. Sandbox, Browser, model, CPU and memory active reservations
  were zero; no job remained queued or running.
- `test-agent-studio-authority-final.log`: five focused tests cover inherited and
  explicit restricted scope, old-version refusal, fresh delegation, revocation,
  changed authorization, foreign instances, uncertainty fences and binary ticket
  lifetime. The SDK retention and native release tests also passed separately.
- `check-agent-studio-final-source.log`: all ten static stages passed on the final
  executable changes. `git diff --check` was clean.

An earlier Browser test used a navigation epoch as a close revision and exposed
the refusal-handling defect. Its run was explicitly acknowledged after successful
physical cleanup and zero Browser/model allocation were independently observed.
Its one uncertain job remains historical and charged; neither acknowledgement nor
the correction rewrote that record or replayed its command.

## Remaining validation limits

The model is still the configured development adapter; inference is remote.
No free-model endpoint has been supplied or validated. Files, CMS state, workers
and VM storage in this fixture are local.

The broad suite is not wholly green. A frozen general run passed 5,106 tests and
hit timeouts in two filesystem bootstrap tests during concurrent native/image
work. The standalone snapshot retry passed; the two-pass CLI bootstrap retry
still exceeded 45 seconds. No bootstrap assertion or deadline was weakened. The
repository-wide architecture scan exceeded its former 15-second deadline; its
bound was raised to 30 seconds with unchanged assertions, and it passed in the
frozen general run. Full native verification was invoked and its separate
upgrade/restart/crash journeys were still being collected at this review point.

Production publication remains gated on a fully reviewed executable commit,
passing verification, the exact versioned build and its sealed native upgrade
proof. This local test instance is not that publication.
