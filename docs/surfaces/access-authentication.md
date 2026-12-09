# Access And Authentication

Identity and account operations are exposed by the required
`ulvia/cms.access` contract. The Edge owns no authentication capability,
account store, administrator store, session secret or authentication route
family. Its only responsibilities are to resolve one request actor through
Access and to apply validated browser session effects returned by Access.

## Official Capabilities

The public account lifecycle is:

| Effect | Capability | Purpose |
| --- | --- | --- |
| query | `resolve-actor` | Resolve one opaque browser credential to anonymous, authenticated or administrator state. |
| command | `login-password` | Prove local credentials and establish a session. |
| command | `logout` | Clear the browser session. |
| command | `signup` | Create or resume a local account. |
| command | `request-email-verification` | Send a verification message without disclosing account existence. |
| command | `confirm-email-verification` | Consume a one-time verification token. |
| command | `request-password-reset` | Send a recovery message without disclosing account existence. |
| command | `confirm-password-reset` | Consume a one-time recovery token and set a password. |

The same contract exposes administrator-only `overview`, `list-users`,
`get-user`, `set-administrator`, `delete-user` and `update-site` capabilities.
An administrator is an ordinary account plus a revisioned Gateway-owned
administrator grant; authorization is not embedded in the authentication
subject record.

## Browser Flow

Pages use the ordinary declarative binding grammar. There is no `edge.auth`
namespace or special browser transport:

```html
<form cms-mutation="ulvia/cms.access:login-password as session">
    <input name="email" type="email" autocomplete="username" required>
    <input name="password" type="password" autocomplete="current-password" required>
    <button type="submit">Log in</button>
</form>
```

This form is a binding fragment, not a complete admitted Page. A full document
needs declared Bloc roots and mutation outcome/error handling; see
[bindings](../blocs/data-bindings.md).

The browser sends either the `cms-session` cookie or an
`Authorization: Bearer` credential. Edge forwards exactly one opaque, typed
credential to the selected `ulvia/cms.access/resolve-actor` capability; it does
not forward arbitrary browser Cookie or Authorization headers to every
capability. Logout also receives the selected opaque credential to revoke the current session.
A Bearer credential has precedence and never falls back to a cookie
when invalid. Actor resolution is memoized only for the lifetime of the current
request.

The Provider resolves the credential through `auth`, joins the membership
with the administrator grant and returns the trusted actor state. Subsequent
capability calls are authorized and dispatched by Gateway; callers cannot
choose their own subject or administrator flag.

## Session Effects

Browser sessions use random opaque tokens; the Provider stores only their SHA-256
hashes in instance-owned persistence. The session cookie expires 30 days after
login, without JavaScript timers or refresh calls. Provider time alone enforces
both seven days since the last authenticated actor resolution and the fixed
30-day deadline. Successful resolutions atomically advance activity, including
background authenticated calls. Public collection assets and health probes do
not count as activity. Expired sessions never revive, even if Mongo TTL cleanup
has not run. Each account retains at most 20 sessions; a new login replaces the
oldest retained login when full.

Logout revokes the selected session before clearing its cookie. Password reset,
password change and account deletion invalidate the account's sessions, including
password proofs started before invalidation. PAT lifetimes are independent. Authentication refuses old signed session cookies; there is no
legacy-session import path.

`login-password` and `logout` declare the contract-level `session` response
effect. The Provider returns semantic data (`establish` with an opaque token and
expiry, or `clear`). Gateway accepts that effect only for a successful
capability whose admitted contract explicitly declares it. Session effects are
currently reserved to public synchronous structured commands in
`ulvia/cms.access`.

Only after validation does Edge emit the fixed `cms-session` cookie with
`HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` on HTTPS and a bounded expiry.
Provider `Set-Cookie` headers never pass through. A provider cannot select a
cookie name, domain or policy.

No authentication Pages are bundled. A collection or site can author login,
confirmation and recovery Pages using these capabilities. Native setup supplies its own protocol screen; the agent SDK owns its local
browser connection form. Local password authentication is implemented. OIDC is intentionally absent; magic links, passkeys or
OIDC can later be added as Access capabilities without adding Edge-owned
authentication endpoints, provided they resolve through the same actor and
session-effect boundary.
