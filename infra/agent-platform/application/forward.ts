/** Preserve encoded response bytes and headers together when forwarding the local Edge. */
export function forward(request: Request, origin: string) {
    const url = new URL(request.url);
    return fetch(new URL(url.pathname + url.search, origin), {
        method: request.method,
        headers: request.headers,
        redirect: "manual",
        decompress: false,
        signal: request.signal,
        ...(["GET", "HEAD"].includes(request.method) ? {} : { body: request.body }),
    });
}
