import { expect, test } from "bun:test";
import { admitSourceRelease } from "@bernouy/ulvia-sources";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import { sourceFixture, emptyReader } from "./fixture";

test("one immutable source contains its API, connection and requirements with verified projections", async () => {
    const source = await admitSourceRelease(await sourceFixture(), emptyReader);
    expect(source.release.sourceId).toBe("example/notes");
    expect(source.release.connection?.endpoint.allowedOrigins).toEqual(["https://notes.example.com"]);
    expect(source.canonicalJson).not.toContain('"providerId"');
    expect(source.canonicalJson).not.toContain('"contractId"');
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(source.canonicalJson)));
    expect(source.digest).toBe(`sha256:${Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("")}`);
    const { api, provider } = await sourceExecutionProjection(source);
    expect(api.release.contractId).toBe(source.release.sourceId);
    expect(provider?.providerId).toBe(source.release.sourceId);
    expect(provider?.source?.digest).toBe(source.digest);
    expect(provider?.source?.hostname).toBe(source.release.hostname);
    expect(provider?.implementations[0]?.digest).toBe(api.digest);
    expect(Object.isFrozen(source.release.capabilities)).toBe(true);
});

test("refuses legacy identity fields, foreign cluster names, unknown connection fields and duplicate requirements", async () => {
    const source = await sourceFixture();
    for (const invalid of [
        { ...source, contractId: source.sourceId },
        { ...source, hostname: "notes.other.cluster" },
        {
            ...source,
            connection: { ...source.connection, endpoint: { allowedOrigins: ["https://notes.other.cluster."] } },
        },
        { ...source, connection: { ...source.connection, providerId: "other/notes" } },
        {
            ...source,
            connection: { ...source.connection, endpoint: { allowedOrigins: ["https://notes.other.cluster"] } },
        },
        {
            ...source,
            requires: [1, 1].map(() => ({
                sourceId: "other/notes",
                capabilityId: "notes.read",
                versionRange: "^1.0.0",
                optional: false,
            })),
        },
    ]) {
        await expect(admitSourceRelease(invalid, emptyReader)).rejects.toBeDefined();
    }
});

test("pins the exact parent source while preserving its API lineage digest", async () => {
    const parent = await admitSourceRelease(await sourceFixture(), emptyReader);
    const child = {
        ...(await sourceFixture("example/extended-notes")),
        capabilities: [
            {
                ...parent.release.capabilities[0]!,
                id: "notes.extended",
                bindings: [{ ...parent.release.capabilities[0]!.bindings[0]!, path: "/extended" }],
            },
        ],
        extends: { sourceId: parent.release.sourceId, version: parent.release.version, digest: parent.digest },
    };
    await expect(admitSourceRelease(child, emptyReader)).rejects.toThrow("parent source");
    const admitted = await admitSourceRelease(child, { get: async () => parent });
    expect((await sourceExecutionProjection(admitted)).api.release.extends?.digest).toBe(
        (await sourceExecutionProjection(parent)).api.digest,
    );
    await expect(
        admitSourceRelease(
            { ...child, extends: { ...child.extends, digest: `sha256:${"0".repeat(64)}` } },
            { get: async () => parent },
        ),
    ).rejects.toThrow("parent source");
});

test("an external hostname remains part of the immutable source identity metadata", async () => {
    const description = { ...(await sourceFixture()), hostname: "content.example.com" };
    const admitted = await admitSourceRelease(description, emptyReader);
    expect(admitted.release.hostname).toBe(description.hostname);
    const internal = await admitSourceRelease(await sourceFixture(), emptyReader);
    expect(admitted.digest).not.toBe(internal.digest);
    expect((await sourceExecutionProjection(admitted)).api.digest).toBe(
        (await sourceExecutionProjection(internal)).api.digest,
    );
});
