import { expect, test } from "bun:test";
import { installationRecord } from "repository/repository/sources/runtime/core/state";
import {
    readSourceInstallationDocument,
    sourceInstallationDocument,
} from "repository/repository/sources/runtime/core/documents";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { installationFixture } from "./fixture";

test("native persisted readers require explicit complete state and matching header/body identities", async () => {
    const f = await installationFixture();
    const original = await f.store.approve(f.command);
    const document = await sourceInstallationDocument(original);
    expect(await readSourceInstallationDocument(document)).toEqual(original);
    for (const altered of [
        { ...document, revision: 2 },
        { ...document, authorityDigest: `sha256:${"b".repeat(64)}` },
        { ...document, bytes: 0 },
        { ...document, bytes: document.bytes + 1 },
        { ...document, sourceId: "example/foreign" },
        { ...document, installationId: "other" },
        { ...document, instanceId: "foreign" },
    ]) {
        await expect(readSourceInstallationDocument(altered)).rejects.toThrow();
    }
    const corruptions = [
        (row: Record<string, any>) => {
            delete row.installation.configuration;
        },
        (row: Record<string, any>) => {
            delete row.installation.authorityId;
        },
        (row: Record<string, any>) => {
            row.installation.providerId = "example/old";
        },
        (row: Record<string, any>) => {
            row.format = "ulvia-provider-installation/v1";
        },
        (row: Record<string, any>) => {
            row.authorityDigest = `sha256:${"b".repeat(64)}`;
        },
        (row: Record<string, any>) => {
            row.observation.observedAt = "2026-12-11T00:00:00Z";
        },
        (row: Record<string, any>) => {
            row.observation.report.account.id = "foreign";
        },
        (row: Record<string, any>) => {
            row.revision = 2;
        },
    ];
    for (const corrupt of corruptions) {
        const row = JSON.parse(document.canonicalJson);
        corrupt(row);
        const canonicalJson = canonicalizeIJson(row);
        await expect(
            readSourceInstallationDocument({ ...document, canonicalJson, bytes: Buffer.byteLength(canonicalJson) }),
        ).rejects.toThrow();
    }
    await expect(readSourceInstallationDocument(document, { ...f.reference, siteId: "foreign" })).rejects.toThrow();
    await expect(sourceInstallationDocument({ ...original, authorityDigest: "sha256:wrong" })).rejects.toThrow();
    await expect(installationRecord(f.installation, Number.NaN)).rejects.toThrow();
    expect(await f.store.get(f.reference)).toEqual(original);
});
