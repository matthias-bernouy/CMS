import { expect } from "bun:test";
import type { monitoringClient } from "./client";
import type { DnsControl } from "../../performance/harness/services/dns/client";

export async function exerciseHosting(client: ReturnType<typeof monitoringClient>, origin: string, dns: DnsControl) {
    const target = new URL(origin);
    target.hostname = `created-${crypto.randomUUID()}.localhost`;
    const input = {
        requestId: crypto.randomUUID(),
        label: "Control journey",
        origin: target.origin,
        administrator: { email: "control-journey@example.test", password: `Fixture-${crypto.randomUUID()}!` },
    };
    const created = await client.hosting("instances.create", input, true);
    expect(created.instance.status).toBe("ready");
    expect(await client.hosting("instances.get", { instanceId: created.instance.id })).toMatchObject(created.instance);
    expect((await client.hosting("instances.create", input, true)).instance.id).toBe(created.instance.id);
    const listed = await client.hosting("instances.list", { after: null, limit: 1 });
    expect(listed.items).toHaveLength(1);
    expect(listed.nextCursor).not.toBeNull();
    const next = await client.hosting("instances.list", { after: listed.nextCursor, limit: 1 });
    expect(next.items[0].id).not.toBe(listed.items[0].id);
    const zone = await client.hosting("zones.claim", { hostname: "control-journey.performance.test" }, true);
    const refused = await client.request(
        "ulvia/cms.hosting",
        "zones.verify",
        { hostname: zone.zone.hostname, expectedRevision: zone.zone.revision },
        true,
    );
    expect(refused.status).toBe(409);
    await refused.body?.cancel();
    const pending = await client.hosting("zones.list", { after: null, limit: 50 });
    expect(pending.items.find((item: { hostname: string }) => item.hostname === zone.zone.hostname)).toMatchObject(
        zone.zone,
    );
    await dns.put(zone.proof.name, zone.proof.value);
    const verified = await client.hosting(
        "zones.verify",
        { hostname: zone.zone.hostname, expectedRevision: zone.zone.revision },
        true,
    );
    expect(verified.state).toBe("verified");
    const admitted = await client.hosting(
        "domains.claim",
        { instanceId: created.instance.id, origin: "https://app.control-journey.performance.test" },
        true,
    );
    expect(admitted.domain.state).toBe("verified");
    const custom = await client.hosting(
        "domains.claim",
        { instanceId: created.instance.id, origin: "https://custom-control-journey.performance.test" },
        true,
    );
    expect(custom.domain.state).toBe("pending");
    const unverified = await client.request(
        "ulvia/cms.hosting",
        "domains.verify",
        { hostname: custom.domain.hostname, expectedRevision: custom.domain.revision },
        true,
    );
    expect(unverified.status).toBe(409);
    await unverified.body?.cancel();
    await dns.put(custom.proof.name, custom.proof.value);
    const customVerified = await client.hosting(
        "domains.verify",
        { hostname: custom.domain.hostname, expectedRevision: custom.domain.revision },
        true,
    );
    expect(customVerified.state).toBe("verified");
    expect(
        (
            await client.hosting(
                "domains.disable",
                { hostname: customVerified.hostname, expectedRevision: customVerified.revision },
                true,
            )
        ).state,
    ).toBe("disabled");
    const alias = new URL(target);
    alias.hostname = `alias-${crypto.randomUUID()}.localhost`;
    const claimed = await client.hosting(
        "domains.claim",
        { instanceId: created.instance.id, origin: alias.origin },
        true,
    );
    const elected = await client.hosting(
        "instances.set-primary-domain",
        {
            instanceId: created.instance.id,
            hostname: alias.hostname,
            expectedInstanceRevision: created.instance.revision,
            expectedDomainRevision: claimed.domain.revision,
        },
        true,
    );
    expect(elected.origin).toBe(alias.origin);
    const redirect = await fetch(target.origin, { redirect: "manual" });
    expect(redirect.status).toBe(308);
    expect(redirect.headers.get("location")).toBe(`${alias.origin}/`);
    await redirect.body?.cancel();
    const originalDomain = async () =>
        (await client.hosting("domains.list", { instanceId: created.instance.id, after: null, limit: 50 })).items.find(
            (item: { hostname: string }) => item.hostname === target.hostname,
        );
    const beforeRefusal = await originalDomain();
    const stale = await client.request(
        "ulvia/cms.hosting",
        "domains.disable",
        { hostname: target.hostname, expectedRevision: created.domain.revision },
        true,
    );
    expect(stale.status).toBe(409);
    await stale.body?.cancel();
    const currentDomain = await originalDomain();
    expect(currentDomain).toEqual(beforeRefusal);
    expect(
        (
            await client.hosting(
                "domains.disable",
                { hostname: target.hostname, expectedRevision: currentDomain.revision },
                true,
            )
        ).state,
    ).toBe("disabled");
    const gone = await fetch(target.origin);
    expect(gone.status).toBe(404);
    await gone.body?.cancel();
    await client.hosting("zones.disable", { hostname: verified.hostname, expectedRevision: verified.revision }, true);
    expect(
        (await client.hosting("domains.list", { instanceId: created.instance.id, after: null, limit: 50 })).items.some(
            (item: { hostname: string; state: string }) =>
                item.hostname === "app.control-journey.performance.test" && item.state === "verified",
        ),
    ).toBe(true);
    const disabled = await client.hosting("instances.disable", { instanceId: created.instance.id }, true);
    expect(disabled.status).toBe("disabled");
    expect((await fetch(alias.origin)).status).toBe(404);
}
