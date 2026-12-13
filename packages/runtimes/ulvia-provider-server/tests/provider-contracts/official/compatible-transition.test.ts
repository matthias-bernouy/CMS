import { beforeAll, expect, test } from "bun:test";
import { admitContractRelease } from "@bernouy/ulvia-sources/language";
import type { ContractRelease } from "@bernouy/ulvia-sources/language";
import type { ProviderInstallationCandidate } from "@bernouy/repository/providers/installations";
import type { ProviderManagementGateway } from "@bernouy/repository/providers/management";
import { compatibleTransitionRetention } from "../../../src/runtime/stores/collections/compatibleRetention";
import { loadSystemArtifacts } from "../../../src/runtime/instances/system/artifacts";
import { repositoryFixture } from "./fixture";

let base:
    | Promise<{
          repository: Awaited<ReturnType<typeof repositoryFixture>>;
          profiles: Awaited<ReturnType<typeof loadSystemArtifacts>>;
      }>
    | undefined;
async function baseFixture() {
    const repository = await repositoryFixture();
    return { repository, profiles: await loadSystemArtifacts(repository.providers) };
}

// Admit the official baseline once; future releases in this test are synthetic.
beforeAll(async () => {
    base ??= baseFixture();
    await base;
}, 15_000);

async function fixture(change: (release: ContractRelease) => ContractRelease = (value) => value) {
    const { repository: f, profiles } = await (base ??= baseFixture());
    const before = profiles.plan.contracts.find(({ contractId }) => contractId === "ulvia/cms.observability")!;
    const source = f.contracts.find(
        ({ release }) => release.contractId === before.contractId && release.version === before.version,
    )!;
    const admission = await admitContractRelease(change({ ...source.release, version: "2.1.0" }));
    const after = {
        contractId: admission.release.contractId,
        version: admission.release.version,
        digest: admission.digest,
    };
    const gateway = {
        siteId: "default",
        releases: {
            ...f.catalogue,
            get: async (id: string, version: string) =>
                id === after.contractId && version === after.version
                    ? { admission, publishedAt: "2026-10-28T00:00:00Z" }
                    : f.catalogue.get(id, version),
        },
    } as unknown as ProviderManagementGateway;
    const target = {
        ...profiles.plan,
        contracts: profiles.plan.contracts.map((pin) => (pin.contractId === after.contractId ? after : pin)),
    };
    const candidate: ProviderInstallationCandidate = {
        id: "official",
        siteId: "default",
        providerId: target.manifest.providerId,
        accountId: "instance:one",
        endpoint: "https://provider.example",
        manifestVersion: target.manifest.version,
        manifestDigest: target.manifest.digest,
        providerTokenRef: "${PROVIDER}",
        configuration: {},
    };
    const abort = new AbortController();
    let pending = false;
    let complete = true;
    const retention = compatibleTransitionRetention(
        {
            snapshot: async () => ({
                complete,
                revision: "one",
                releases: [{ ...before, location: pending ? "transition:pending/target" : "site:default/selection" }],
            }),
            isCurrent: async () => true,
        },
        gateway,
        candidate.accountId,
        target,
        { signal: abort.signal, throwIfLeaseLost: () => abort.signal.throwIfAborted() },
    );
    return {
        before,
        after,
        candidate,
        retention,
        abort,
        setUnknown: () => {
            complete = false;
        },
        setPending: () => {
            pending = true;
        },
    };
}

test("a compatible admitted minor release replaces the selected release during the fenced transition", async () => {
    const f = await fixture();
    expect(await f.retention.canReplace!(f.candidate, f.before, f.after)).toBe(true);
    expect(await f.retention.canReplace!({ ...f.candidate, siteId: "other" }, f.before, f.after)).toBe(false);
    expect(await f.retention.canReplace!({ ...f.candidate, accountId: "instance:other" }, f.before, f.after)).toBe(
        false,
    );
    expect(await f.retention.canReplace!({ ...f.candidate, manifestDigest: f.before.digest }, f.before, f.after)).toBe(
        false,
    );
    expect(await f.retention.canReplace!(f.candidate, { ...f.before, digest: f.after.digest }, f.after)).toBe(false);
    f.setPending();
    expect(await f.retention.canReplace!(f.candidate, f.before, f.after)).toBe(false);
});

test("an admitted consumer-compatible major label retains every old HTTP operation under the same fenced checks", async () => {
    const f = await fixture((release) => ({ ...release, version: "3.0.0" }));
    expect(await f.retention.canReplace!(f.candidate, f.before, f.after)).toBe(true);
    f.setUnknown();
    expect(await f.retention.canReplace!(f.candidate, f.before, f.after)).toBe(false);
});

test("SemVer alone does not authorize changed access, input bounds or HTTP routes", async () => {
    const changes: ((release: ContractRelease) => ContractRelease)[] = [
        (release) => ({ ...release, version: "2.0.0" }),
        (release) => ({
            ...release,
            version: "3.0.0",
            capabilities: release.capabilities.map((capability) => ({ ...capability, access: "public" })),
        }),
        (release) => ({
            ...release,
            capabilities: release.capabilities.map((capability) =>
                capability.id === "logs.query"
                    ? { ...capability, input: { ...capability.input, required: ["limit"] } }
                    : capability,
            ),
        }),
        (release) => ({
            ...release,
            capabilities: release.capabilities.map((capability) => ({
                ...capability,
                bindings: capability.bindings.map((binding) =>
                    binding.transport === "http" ? { ...binding, path: `/changed${binding.path}` } : binding,
                ),
            })),
        }),
    ];
    for (const change of changes) {
        const f = await fixture(change);
        expect(await f.retention.canReplace!(f.candidate, f.before, f.after)).toBe(false);
    }
});

test("a lost transition lease revokes replacement authority and the final revision check", async () => {
    const f = await fixture();
    f.setUnknown();
    expect(await f.retention.canReplace!(f.candidate, f.before, f.after)).toBe(false);
    f.abort.abort(new Error("Lease lost"));
    await expect(f.retention.canReplace!(f.candidate, f.before, f.after)).rejects.toThrow("Lease lost");
    await expect(f.retention.isCurrent({ siteId: "default", installationId: "official" }, "one")).rejects.toThrow(
        "Lease lost",
    );
});
