# Email features

| Package | Role |
| --- | --- |
| `base/` — `@bernouy/email` | Transport-neutral delivery port, shared message schemas and memory/console implementations. |
| `smtp/` — `@bernouy/email-smtp` | SMTP administration and secret-backed delivery; inherits Emailer's send executor. |

Each package exposes its complete SDK feature through `./feature` and business
ports/errors through its root. `@bernouy/email-smtp/nodemailer` is a runtime-only
adapter. The Provider surface supplies manifest requirements and error presentation;
runtimes inject concrete SMTP and secret storage.

Message authors own business composition. Templates owns reusable publications;
Access owns account-purpose associations. Emailer owns delivery, not a second
template system. SMTP passwords stay behind the injected secret store and never
appear in public DTOs or diagnostics. Internal normalization checks remain distinct
from public wire schemas and run after merging retained configuration.

## Reference

- [Feature authoring](../../../docs/development/sdk-authoring.md): schemas,
  capability/service types, inherited execution, mocks and domain error policy.
- [SDK releases](../../../docs/development/sdk-releases.md) and
  [runtime receipts](../../../docs/development/sdk-runtime.md#smtp-replay-and-uncertain-delivery).
- [Email templates and account composition](../../../docs/architecture/email-templates.md).
- Local invariants: [Emailer](base/AGENTS.md), [SMTP](smtp/AGENTS.md).
