import { expect, test } from "bun:test";
import { InMemorySourceCatalogue } from "@bernouy/repository/sources";
import { InMemorySourceInstallationStore } from "@bernouy/repository/sources/runtime";
import { catalogueContract } from "../resources/contract";
import { catalogueProvider } from "../resources/provider";
import { decodeMetadataSeed, metadataConnectionSecretRef } from "../state/seed";
import { metadataFixtureScope } from "../state/scope";

test("real metadata fixtures admit sixty-four independent documents and pin each executable Source to its exact documentation release", async () => {
    const releases = new InMemorySourceCatalogue();
    const large = await catalogueContract("performance-metadata", 0, true);
    expect(large.documents).toHaveLength(64);
    expect(large.assets.reduce((sum, row) => sum + row.bytes.byteLength, 0)).toBeGreaterThan(256 * 1024);
    expect(new Set(large.documents.map((row) => row.path)).size).toBe(64);
    expect(large.admission.release.capabilities).toHaveLength(64);
    await expect(catalogueContract("performance-metadata", 128, false)).rejects.toThrow("bound");
    const first = await catalogueContract("performance-metadata", 0, false);
    const next = await catalogueContract("performance-metadata", 1, false);
    expect(first.documents[0]!.content.length).toBeGreaterThan(16384);
    expect(first.digest).not.toBe(next.digest);
    await releases.publish(first.admission);
    await releases.publish(next.admission);
    const original = await catalogueProvider("performance-metadata", 0, 0, [first], releases);
    const retained = await catalogueProvider("performance-metadata", 0, 1, [first, next], releases);
    expect(original.admission.release.extends?.digest).toBe(first.digest);
    expect(retained.admission.release.extends?.digest).toBe(next.digest);
    await releases.publish(original.admission);
    const compatible = await catalogueProvider("performance-metadata", 0, 1, [first], releases);
    await releases.publish(compatible.admission);
    await releases.publish(retained.admission);
    const clock = () => new Date().toISOString();
    const scope = { instanceId: "instance:local", siteId: "default" };
    const store = new InMemorySourceInstallationStore(
        scope,
        { get: releases.get.bind(releases), isSelectable: async () => true },
        clock,
    );
    const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const reference = { ...scope, sourceId: original.id, installationId: id };
    const command = (resource: typeof original) => {
        const source = { sourceId: resource.id, version: resource.version, digest: resource.digest };
        const candidate = {
            ...scope,
            id,
            source,
            authorityId: resource.id,
            accountId: "owned-account",
            runtimeInstanceId: "instance:runtime",
            endpoint: "http://ulvia-provider:5103",
            credentialRef: metadataConnectionSecretRef(id),
            gatewayCredentialRef: "${METADATA_REVERSE}",
            configuration: {},
        };
        const report = {
            protocol: "ulvia-source-runtime/v1",
            source,
            instanceId: candidate.runtimeInstanceId,
            account: { id: candidate.accountId, label: "Controlled fixture" },
            build: { version: "1.0.0", digest: resource.digest },
            status: "ready",
        };
        return { candidate, report, preparedAt: clock(), approvedBy: "owned-administrator" };
    };
    expect(() => metadataConnectionSecretRef("outside-owned-id")).toThrow("connection-id");
    const initial = command(original);
    await expect(
        store.approve({ ...initial, candidate: { ...initial.candidate, credentialRef: "invalid" } }),
    ).rejects.toThrow();
    expect(await store.get(reference)).toBeNull();
    const installed = await store.approve(initial);
    const observed = await store.recordObservation(reference, installed.revision, initial.report);
    await expect(
        store.upgrade(reference, observed.revision, initial.candidate.source, command(retained), async () => {}),
    ).rejects.toThrow("SOURCE_UPGRADE_INCOMPATIBLE");
    expect(await store.get(reference)).toEqual(observed);
    const updated = command(compatible);
    const modified = await store.upgrade(
        reference,
        observed.revision,
        initial.candidate.source,
        updated,
        async () => {},
    );
    expect(modified.revision).toBe(3);
    expect(modified.observation?.report.source).toEqual(updated.candidate.source);
    expect(() => store.get({ ...reference, siteId: "foreign" })).toThrow();
});

test("metadata fixture storage and credential lookup refuse production, main and foreign-stack targets", () => {
    const stack = { id: "ulvia-lab-aabbccdd", providerName: "ulvia-lab-aabbccdd-provider" };
    const site = {
        url: "http://perf-flow-0123456789abcdef01234567.localhost:3000",
        instanceId: "instance:00000000-0000-4000-8000-000000000001",
    };
    expect(metadataFixtureScope(stack, site, "http://main.localhost:3000")).toBe(
        "ulvia-lab-aabbccdd-perf-flow-0123456789abcdef01234567",
    );
    for (const url of [
        "https://ulvia.fr",
        "http://main.localhost:3000",
        "http://perf-flow-0123456789abcdef01234567.localhost:3001",
        `${site.url}/path`,
        `http://private:token@perf-flow-0123456789abcdef01234567.localhost:3000`,
    ]) {
        expect(() => metadataFixtureScope(stack, { ...site, url }, "http://main.localhost:3000")).toThrow();
    }
    expect(() =>
        metadataFixtureScope({ ...stack, providerName: "foreign-provider" }, site, "http://main.localhost:3000"),
    ).toThrow();
});

test("metadata worker domain refusals never become accepted fixture data and do not expose exception messages", () => {
    const value = {
        failure: { phase: "observe", code: "identity_mismatch", processed: 0, message: "Bearer private-example-token" },
    };
    expect(() => decodeMetadataSeed(value, [])).toThrow("metadata-fixture-worker-observe-identity_mismatch");
    try {
        decodeMetadataSeed(value, []);
    } catch (error) {
        expect(String(error)).not.toContain("private-example-token");
    }
    expect(() =>
        decodeMetadataSeed({ failure: { phase: "unsafe message text", code: "Bearer private-example-token" } }, []),
    ).toThrow("metadata-fixture-worker-internal-internal");
});
