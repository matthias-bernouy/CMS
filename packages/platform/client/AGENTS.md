# Ulvia HTTP Client

Client-only Platform package. Depend on Platform and Foundation exports.
Keep filesystem, environment and CLI code in the client runtime. Inject credential
resolution; resolve credentials before every request, including prepared calls.
Refuse redirects and cross-origin credential forwarding. Metadata is never an
authorization grant. Do not retry commands automatically or hide declared errors.
