import { repositoryUrl } from "repository/repository/publication/transport/index";
import { RemoteRepositoryClient } from "repository/repository/publication/client";
import { RepositoryNamespaceClient } from "repository/repository/namespaces/transport/client";
import { expect, test } from "bun:test";
import { repositoryBaseUrl } from "../../../src/repository-http/baseUrl";
import { getRepositoryBytes, MAX_REPOSITORY_RESPONSE_BYTES } from "../../../src/repository-http/getBytes";

test("repository transport rejects redirects and oversized responses", async () => {
    const server = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch(request) {
            const path = new URL(request.url).pathname;
            if (path.endsWith("/redirect")) {
                return Response.redirect(new URL("/small", request.url));
            }
            return new Response(new Uint8Array(path.endsWith("/large") ? MAX_REPOSITORY_RESPONSE_BYTES + 1 : 2));
        },
    });
    try {
        const base = repositoryBaseUrl(`http://127.0.0.1:${server.port}`, "Collection");
        expect(await getRepositoryBytes(base, "small", "Collection")).toEqual(new Uint8Array(2));
        await expect(getRepositoryBytes(base, "redirect", "Collection")).rejects.toThrow();
        await expect(getRepositoryBytes(base, "large", "Collection")).rejects.toThrow("response too large");
    } finally {
        server.stop(true);
    }
});

test("repository base URLs reject credentials and non-HTTPS remote hosts", () => {
    expect(() => repositoryBaseUrl("http://example.com", "Provider")).toThrow("HTTPS or explicitly allowed HTTP");
    expect(repositoryBaseUrl("http://repository:3100", "Provider", { allowInsecureHttp: true }).href).toBe(
        "http://repository:3100/.cms/call/ulvia/repository/",
    );
    expect(() => repositoryBaseUrl("https://user:pass@example.com", "Provider")).toThrow("URL credentials");
});

test("shared local tenants keep HTTP transport confined to localhost names", () => {
    expect(repositoryBaseUrl("http://registry.localhost:5100", "Provider").origin).toBe(
        "http://registry.localhost:5100",
    );
    expect(() => new RepositoryNamespaceClient("http://registry.localhost:5100")).not.toThrow();
    expect(() => new RemoteRepositoryClient("http://registry.localhost:5100")).not.toThrow();
    for (const origin of [
        "http://registry.localhost.example",
        "http://localhost-example.com",
        "http://user:password@registry.localhost",
        "http://registry.localhost/path",
    ]) {
        expect(() => repositoryBaseUrl(origin, "Provider")).toThrow();
    }
});

test("repository transport accepts runtime-owned outbound request decoration", async () => {
    let observed: Headers | undefined;
    const request = async (_url: URL, init: RequestInit) => {
        observed = new Headers(init.headers);
        return new Response(new Uint8Array([1]));
    };
    const base = repositoryBaseUrl("http://127.0.0.1:1", "Collection");

    await getRepositoryBytes(base, "release", "Collection", { request });

    expect(observed?.get("accept")).toBe("application/json");
});

test("PAT Repository clients retain HTTPS defaults and accept only a host-configured HTTP exception", () => {
    expect(() => new RepositoryNamespaceClient("http://repository:3000")).toThrow();
    expect(() => new RemoteRepositoryClient("http://repository:3000")).toThrow();
    expect(() => new RepositoryNamespaceClient("http://repository:3000", { allowInsecureHttp: true })).not.toThrow();
    expect(
        () => new RemoteRepositoryClient("http://repository:3000", undefined, { allowInsecureHttp: true }),
    ).not.toThrow();
    expect(repositoryUrl("http://repository:3000", { allowInsecureHttp: true }).href).toBe(
        "http://repository:3000/.cms/call/ulvia/repository/",
    );
    expect(() => repositoryUrl("http://user:password@repository:3000", { allowInsecureHttp: true })).toThrow();
    expect(() => repositoryUrl("file:///tmp/repository", { allowInsecureHttp: true })).toThrow();
});
