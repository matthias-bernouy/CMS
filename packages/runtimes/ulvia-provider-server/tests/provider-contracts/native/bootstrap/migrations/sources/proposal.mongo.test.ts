import { assertProposalSafety } from "./proposal.safety";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { contentMongo } from "../../../../../../../../../tests/integration/content/mongo";
import { sourceMigrationFixture } from "./fixture";
import { releaseMaintenancePlan, applyReleaseMaintenance } from "../../../../../../src/maintenance/system/release";
import { sourceExecutionStores } from "../../../../../../src/maintenance/forms/stores";
import { proposeOfficialSourceState } from "../../../../../../src/maintenance/system/native-state/proposal";
import type { OfficialSourceStateSnapshot } from "../../../../../../src/maintenance/system/native-state/interfaces";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")(
    "reviewed official native state proposals",
    () => {
        let mongo: Awaited<ReturnType<typeof contentMongo>>;
        beforeAll(async () => {
            mongo = await contentMongo();
        }, 30_000);
        afterAll(async () => {
            await mongo?.close();
        }, 30_000);

        test("five known sites retain scoped authority and denials without machine/delegation expansion or database mutation", async () => {
            const sites: Awaited<ReturnType<typeof sourceMigrationFixture>>[] = [];
            try {
                for (let index = 0; index < 5; index++) {
                    sites.push(await sourceMigrationFixture(mongo.client, index));
                }
                const first = sites[0]!;
                const review = await releaseMaintenancePlan(
                    mongo.client,
                    first.artifacts,
                    first.bootstrap,
                    first.endpoint,
                );
                await applyReleaseMaintenance(
                    mongo.client,
                    first.artifacts,
                    first.bootstrap,
                    first.endpoint,
                    review.digest,
                    { forms: async () => {}, system: async () => {} },
                );
                for (const site of sites) {
                    const instance = (await site.registry.get(site.instance.id))!;
                    const stores = sourceExecutionStores(site.db);
                    const installed = (await stores.installations.list("default"))[0]!;
                    const selected = (await stores.selections.get("default"))!;
                    const snapshot: OfficialSourceStateSnapshot = {
                        scope: { instanceId: instance.id, siteId: "default" },
                        plan: instance.systemPlan!,
                        installation: installed,
                        selected,
                    };
                    const now = new Date().toISOString();
                    let operations = 0;
                    const record = () => {
                        operations++;
                    };
                    mongo.client.on("commandStarted", record);
                    let proposal: Awaited<ReturnType<typeof proposeOfficialSourceState>>;
                    try {
                        proposal = await proposeOfficialSourceState(snapshot, site.artifacts, site.endpoint, now);
                    } finally {
                        mongo.client.off("commandStarted", record);
                    }
                    expect(operations).toBe(0);
                    expect(proposal.runtimeReadiness).toBe("not-evaluated");
                    expect(proposal.retired).toEqual(["ulvia/provider.connections"]);
                    expect(proposal.installations).toHaveLength(instance.systemPlan!.sources!.length - 1);
                    expect(
                        proposal.selections.every(({ installationId }) => installationId === installed.installation.id),
                    ).toBe(true);
                    expect(
                        new Set(proposal.installations.map(({ candidate }) => candidate.runtimeInstanceId)).size,
                    ).toBe(proposal.installations.length);
                    expect(
                        proposal.installations.every(
                            ({ candidate }) =>
                                candidate.authorityId === installed.installation.providerId &&
                                candidate.accountId === instance.id &&
                                candidate.runtimeInstanceId !== instance.id &&
                                candidate.credentialRef !== installed.installation.providerTokenRef,
                        ),
                    ).toBe(true);
                    expect(proposal.grants.denied).toEqual(
                        selected.grants.denied.map(({ contractId: sourceId, capabilityId }) => ({
                            sourceId,
                            capabilityId,
                        })),
                    );
                    if (site === first) {
                        await assertProposalSafety(snapshot, site.artifacts, site.endpoint, now);
                    }
                    expect(canonicalizeIJson(proposal)).not.toContain('"observation"');
                    expect(canonicalizeIJson(proposal)).not.toContain('"manifest"');
                    expect(canonicalizeIJson(proposal)).not.toContain('"contractId"');
                    expect(proposal).toEqual(
                        await proposeOfficialSourceState(
                            snapshot,
                            site.artifacts,
                            site.endpoint,
                            new Date(Date.parse(now) + 60_000).toISOString(),
                        ),
                    );
                    await expect(
                        proposeOfficialSourceState(
                            {
                                ...snapshot,
                                installation: {
                                    ...installed,
                                    installation: { ...installed.installation, accountId: "foreign-account" },
                                },
                            },
                            site.artifacts,
                            site.endpoint,
                            now,
                        ),
                    ).rejects.toThrow("UNREVIEWED_SNAPSHOT");
                    await expect(
                        proposeOfficialSourceState(
                            {
                                ...snapshot,
                                selected: {
                                    ...selected,
                                    plan: {
                                        ...selected.plan,
                                        selections: selected.plan.selections.map((entry, index) =>
                                            index ? entry : { ...entry, installationId: "external-installation" },
                                        ),
                                    },
                                },
                            },
                            site.artifacts,
                            site.endpoint,
                            now,
                        ),
                    ).rejects.toThrow("EXTERNAL_OR_INCOMPLETE");
                    expect(await site.registry.get(instance.id)).toEqual(instance);
                    expect((await stores.installations.list("default"))[0]).toEqual(installed);
                    expect(await stores.selections.get("default")).toEqual(selected);
                    expect(await site.db.collection("cms_source_installations").countDocuments()).toBe(0);
                    expect(await site.db.collection("cms_source_selections").countDocuments()).toBe(0);
                }
            } finally {
                for (const site of sites) {
                    await site.close();
                }
            }
        }, 240_000);
    },
);
