import { expect, test } from "bun:test";
import { sourceHostname, assertSourceHostname } from "@bernouy/ulvia-sources";

test("cluster names preserve namespace ownership, dotted boundaries and hyphens", async () => {
    expect(await sourceHostname("ulvia/content")).toBe("content.ulvia.cluster");
    const identities = [
        "ulvia/cms.content",
        "ulvia/cms-content",
        "acme.shop/content",
        "shop/content.acme",
        "acme-shop/content",
        "acme.shop/content-d",
    ];
    const names = await Promise.all(identities.map(sourceHostname));
    expect(new Set(names).size).toBe(identities.length);
    expect(await sourceHostname("ulvia/cms.content")).toBe("cms--dcontent.ulvia.cluster");
});

test("maximum identities remain stable and fit DNS limits", async () => {
    const id = `${"a".repeat(96)}/${"b".repeat(96)}`;
    const hostname = await sourceHostname(id);
    expect(hostname).toBe(await sourceHostname(id));
    expect(hostname.length).toBeLessThanOrEqual(253);
    expect(hostname.split(".").every((label) => label.length <= 63)).toBe(true);
    await expect(sourceHostname("../bad")).rejects.toBeDefined();
});

test("external DNS references are accepted while malformed and foreign cluster references refuse", async () => {
    await assertSourceHostname("content.example.com", "ulvia/content");
    await assertSourceHostname("xn--bcher-kva.example", "ulvia/content");
    await assertSourceHostname(await sourceHostname("ulvia/content"), "ulvia/content");
    for (const host of [
        "content.other.cluster",
        "Content.example.com",
        "https://content.example.com",
        "*.example.com",
        "example.com.",
        "127.0.0.1",
        "localhost",
        "a..com",
        "-a.example",
        "a.example:443",
        "evil.com/path",
    ]) {
        await expect(assertSourceHostname(host, "ulvia/content")).rejects.toBeDefined();
    }
});
