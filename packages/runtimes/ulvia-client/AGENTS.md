# Ulvia Client CLI

Composition root for the public HTTP client. Read environment only in the index.ts and node.ts composition roots.
Keep PATs out of arguments and output. Configuration is private, bounded and
atomic. Resolve saved credentials again before every request; replacement or
logout invalidates active clients. This runtime starts no CMS service.
