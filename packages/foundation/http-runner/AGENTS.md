# @bernouy/http-runner

Foundation HTTP mounting seam. It owns the `Runner` interface, `BunRunner`,
cache helpers, compression, CSP helpers, request IP capture, and test server
utilities.

## Boundaries

- This package is CMS-agnostic. Keep imports within Foundation and generic external libraries.
- Root export exposes the server runner and shared HTTP helpers.
- `./html` is the browser-safe helper subpath. Keep it free of Bun/Node server
  imports.
- `./testing` exposes test server helpers only.

## Runner Semantics

- `BunRunner` matches routes lazily per request. Routes added after `start()`
  are honored.
- `start()` accepts only `{ port, hostname }` listener options. Composition roots own listener hosts.
- `BunRunner.handle(request)` dispatches mounted routes without starting a listener.
  Composed hosts can therefore keep independent route trees behind one socket.
  The outer listener remains responsible for capturing the request's peer address.
- Exact and `:param` path segments are supported. No regex or catch-all routing.
- Route lookup is linear by method/path registration order. First match wins.
- Default endpoints run only when no route matches. The deepest matching prefix
  wins.
- `removeRoutesByPathPrefix(prefix)` removes routes and default endpoints under
  that prefix. It does not clear global middlewares.

## Groups

`group(prefix, callback, middlewares)` creates a scoped runner sharing the
parent route/default endpoint arrays while exposing a normalized `basePath`.

If you add a method to `BunRunner`, also expose it on the scoped runner literal
inside `group()`, otherwise grouped consumers will not see it.

## Middleware And Errors

Middlewares run in this order:

1. global middlewares registered with `use()`;
2. group/route middlewares.

Thrown errors bubble to the top-level dispatch boundary. Explicit public HTTP
errors retain their status, safe message and public code; unknown errors are
logged and become a generic 500 body. Every response carries its request ID and
returned 5xx responses are logged even when no exception was thrown. Do not leak
internal error fields in the response body.

- `retainResponseResource` owns a borrowed resource until the response body ends,
  errors, is cancelled or the request aborts. It is CMS-agnostic and used by both
  Provider and Edge; do not release their runtime leases immediately on returning
  a streamed Response. Bounded request body readers live beside it under
  `core/request/body/`; the architecture checker names that exact implementation.
  Cancellation/abort must release the borrowed resource and reader lock promptly,
  even if an upstream cancellation hook stalls or rejects. Start upstream cleanup
  without awaiting that untrusted hook; finish the local lease exactly once.
