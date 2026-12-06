# Control Page indexing

Use `pages.get` to read the Page revision and its `indexing` policy. `enabled`
allows search engine indexing; `configured` distinguishes an explicit stored
policy from the existing default; `dynamic` indicates an entity-backed Page.
An absent stored policy permits indexing. Reading it does not persist defaults.

Call `pages.update-indexing` with `id`, the current `expectedRevision` and a
boolean `enabled`. This administrator command affects the whole Page across all
languages. It preserves publication, content, routes, localized SEO text and
any dynamic entity resolution/discovery configuration. Read the returned
revision before another edit. On a conflict, reread and reassess the change.

Disable indexing for published error, login or administration Pages that should
remain accessible without appearing in search results. The command does not
unpublish a Page, restrict access or remove an existing search result instantly.
It asks compliant crawlers not to index the Page by emitting `noindex,follow`.
Authentication and authorization remain separate controls.

Verify the saved policy with `pages.get`, then inspect the public HTML. Disabled
Pages emit `<meta name="robots" content="noindex,follow">`; their URLs are
excluded from newly generated sitemaps, including dynamic discovered URLs and
language variants. A persisted sitemap snapshot must be refreshed before it
reflects a changed policy. A dynamic Page's base URL may remain `noindex` even
when its entity URLs are enabled; `enabled` is the policy, not an observation of
a specific URL or a search engine's index.

Reenable with `enabled: true` and the latest revision. This permits indexing;
it does not guarantee that a crawler will index the Page.
