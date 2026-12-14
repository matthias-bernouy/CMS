# Agent Studio integration

```sh
ULVIA_RUN_AGENT_STUDIO_BROWSER=1 bun test tests/integration/agents/studio.browser.test.ts
```

Requires installed Playwright Chromium. The test serves actual Studio assets
through intercepted browser requests. All non-fixture destinations are refused.
It checks escaped archive text, selected-run activity, delayed conversation
navigation, per-conversation drafts, workspace errors and a single run submission.
There is no model request, existing account, persistent CMS fixture or site reproduction.

The Chromium stage of `bun run verify` enables this test. Feature and runtime tests
cover the live Gateway and worker boundaries separately.
