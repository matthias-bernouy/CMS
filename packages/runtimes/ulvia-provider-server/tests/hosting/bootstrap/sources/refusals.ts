import { validateProviderRuntimeReport } from "@bernouy/ulvia-sources/execution/installations";
import { ProviderIdentityAliases } from "@bernouy/cms-gateway/identity";
import { MongoAdministratorGrantStore } from "@bernouy/cms-gateway/access/mongo";
import type { sourceTestTransport } from "./transport";
import { expect } from "bun:test";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import type { ProviderInstanceRecord, ProviderInstanceRuntimeCredentials } from "@bernouy/ulvia-provider";
import type { ProviderStores } from "../../../../src/runtime/stores/providerStores";
import type { hostingRuntimeFixture } from "../../runtime-fixture";
import { readRemoteProviderReport } from "../../../../src/runtime/gateway/providers/readReport";

export async function sourceConnectionRefusals(
    fixture: Awaited<ReturnType<typeof hostingRuntimeFixture>>,
    instance: ProviderInstanceRecord,
    source: AdmittedSourceRelease,
    credentials: ProviderInstanceRuntimeCredentials,
    stores: ProviderStores,
    wire: ReturnType<typeof sourceTestTransport>,
) {
    const before = await stores.installations.list("default");
    const pin = {
        sourceId: source.release.sourceId,
        version: source.release.version,
        digest: source.digest,
        hostname: source.release.hostname,
    };
    const read = (proof = pin, token = credentials.invocationSecret) =>
        readRemoteProviderReport(fixture.env.ULVIA_PROVIDER_PUBLIC_URL, token, wire.network, proof);
    expect((await read()).instanceId).toBe(instance.id);
    await expect(read({ ...pin, digest: `sha256:${"0".repeat(64)}` })).rejects.toThrow("unavailable");
    await expect(read({ ...pin, sourceId: "ulvia/cluster.logs" })).rejects.toThrow("unavailable");
    await expect(read(pin, "wrong-instance-credential")).rejects.toThrow("unavailable");
    const url = new URL("/ulvia/report", wire.origin);
    url.searchParams.set("sourceId", pin.sourceId);
    const response = await fetch(url, { headers: { authorization: `Bearer ${credentials.invocationSecret}` } });
    expect(response.status).toBe(400);
    const [administrator] = await new MongoAdministratorGrantStore(stores.db).list();
    const subjectId = await new ProviderIdentityAliases(stores.identities).getOrCreate(
        { providerId: instance.systemPlan!.manifest.providerId },
        administrator!,
    );
    const foreign = await fixture.hosting.services.instances.create(
        { instanceId: instance.id, subjectId },
        {
            requestId: crypto.randomUUID(),
            label: "Foreign Source account",
            origin: "http://foreign-source.localhost",
            administrator: { email: "foreign@example.test", password: "foreign-source-password" },
        },
    );
    const foreignCredentials = (await fixture.credentials.read(foreign.instance.id))!;
    const foreignReport = await read(pin, foreignCredentials.invocationSecret);
    expect(foreignReport.instanceId).toBe(foreign.instance.id);
    const approved = (await stores.manifests.get(pin.sourceId, pin.version))!;
    expect(() =>
        validateProviderRuntimeReport(foreignReport, approved.admission, {
            endpoint: fixture.env.ULVIA_PROVIDER_PUBLIC_URL,
            accountId: instance.id,
        }),
    ).toThrow("connected account");
    expect(await stores.installations.list("default")).toEqual(before);
    const host = await readRemoteProviderReport(
        fixture.env.ULVIA_PROVIDER_PUBLIC_URL,
        credentials.invocationSecret,
        wire.network,
    );
    expect(host.providerId).toBe(instance.systemPlan!.manifest.providerId);
    expect(host.manifest).toEqual({
        version: instance.systemPlan!.manifest.version,
        digest: instance.systemPlan!.manifest.digest,
    });
}
