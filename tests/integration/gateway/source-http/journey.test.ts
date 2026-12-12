import { expect, test } from "bun:test";
import { signSourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import { nativeHttpJourney, SECRET } from "./fixture";

test("native catalogue, approval, selection, signed HTTP and SDK serve reads and authorized writes without manifests", async () => {
    const f = await nativeHttpJourney();
    try {
        const request = {
            route: f.route,
            requestId: crypto.randomUUID(),
            bindingId: "http",
            capabilityId: "notes.read",
            actor: { kind: "anonymous" as const },
            input: {},
        };
        expect(await f.transport.send(request)).toMatchObject({ kind: "success", output: { text: "before" } });
        expect(f.hooks.lastExchange!.claims).toMatchObject({
            instanceId: "cms:native",
            runtimeInstanceId: "runtime:separate-audience",
            source: f.pin,
            requested: f.pin,
        });
        expect(
            await f.transport.send({
                ...request,
                actor: { kind: "user", subjectId: "opaque-authority-alias-".padEnd(128, "a") },
                eventCausation: Array.from({ length: 32 }, (_, index) => index.toString(16).padStart(64, "0")),
            }),
        ).toMatchObject({ kind: "success", output: { text: "before" } });
        expect(signSourceInvocationToken(SECRET, f.hooks.lastExchange!.claims).length).toBeGreaterThan(4096);
        const write = {
            ...request,
            requestId: crypto.randomUUID(),
            capabilityId: "notes.write",
            actor: { kind: "administrator" as const, subjectId: "opaque-authority-alias" },
            input: { text: "after" },
        };
        expect(await f.transport.send(write)).toMatchObject({ kind: "success", output: true });
        expect(f.state()).toEqual({ text: "after", writes: 1 });
        for (const patch of [{ input: { text: "x".repeat(33) } }, { actor: { kind: "anonymous" as const } }]) {
            await expect(f.transport.send({ ...write, ...patch })).rejects.toThrow();
            expect(f.state()).toEqual({ text: "after", writes: 1 });
        }
        const original = f.hooks.lastExchange!.claims;
        for (const patch of [
            { instanceId: "foreign-cms" },
            { siteId: "foreign-site" },
            { runtimeInstanceId: "foreign-runtime" },
            { source: { ...f.pin, digest: `sha256:${"b".repeat(64)}` } },
        ]) {
            const response = await fetch(`${f.origin}/notes`, {
                method: "POST",
                headers: {
                    authorization: `Bearer ${signSourceInvocationToken(SECRET, { ...original, ...patch })}`,
                    "x-ulvia-request-id": original.requestId,
                    "content-type": "application/json",
                },
                body: JSON.stringify({ text: "foreign write" }),
            });
            expect(response.status).toBe(401);
            await response.arrayBuffer();
            expect(f.state()).toEqual({ text: "after", writes: 1 });
        }
        f.hooks.allow = false;
        await expect(f.transport.send(write)).rejects.toThrow();
        expect(f.state()).toEqual({ text: "after", writes: 1 });
    } finally {
        await f.close();
    }
});

test("revocation during actual DNS preparation invalidates the prepared route before native HTTP dispatch", async () => {
    const f = await nativeHttpJourney();
    try {
        f.hooks.afterDns = async () => {
            await f.installations.setStatus(
                { ...f.scope, sourceId: f.pin.sourceId, installationId: f.row.installation.id },
                f.row.revision,
                "revoked",
            );
        };
        await expect(
            f.transport.send({
                route: f.route,
                requestId: crypto.randomUUID(),
                bindingId: "http",
                capabilityId: "notes.write",
                actor: { kind: "administrator", subjectId: "opaque-authority-alias" },
                input: { text: "refused" },
            }),
        ).rejects.toThrow();
        expect(f.state()).toEqual({ text: "before", writes: 0 });
        expect(await f.resolver.isCurrent(f.route)).toBe(false);
    } finally {
        await f.close();
    }
});
