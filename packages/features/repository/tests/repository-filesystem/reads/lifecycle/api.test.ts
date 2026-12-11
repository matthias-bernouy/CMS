import { expect, test } from "bun:test";
import { ownerFixture, jsonRequest } from "../../../repository-http/publicationFixtures";
import { fixture, coordinate } from "./fixture";

test("archive API verifies ownership, strict scopes and revisions before any mutation", async () => {
    const f = await fixture();
    const { application, owner } = await ownerFixture(f.root);
    try {
        await f.add();
        const other = await application.account("foreign-owner");
        const body = { ...coordinate, namespaceRevision: 1, expectedRevision: 0, reason: "Review" };
        const call = (action: string, value: Record<string, unknown>, token = owner.token, method = "POST") =>
            application.handle(jsonRequest(`/v1/collections/${action}`, token, value, method));
        const initial = await call("archive-state", { ...coordinate, namespaceRevision: 1 }, owner.token, "QUERY");
        expect(initial.status).toBe(200);
        expect(await initial.json()).toMatchObject({ revision: 0, collection: { status: "active" } });
        expect((await call("archive-collection", body, other.token)).status).toBe(409);
        expect((await call("archive-collection-version", body)).status).toBe(400);
        expect((await call("archive-collection", { ...body, version: "1.0.0" })).status).toBe(400);
        expect(
            (await application.service.archives.get({ ...coordinate, namespaceRevision: 1 }, owner.accountId)).revision,
        ).toBe(0);
        const archived = await call("archive-collection-version", { ...body, version: "1.0.0" });
        expect(archived.status).toBe(200);
        expect(await archived.json()).toMatchObject({
            revision: 1,
            versions: [{ version: "1.0.0", status: "archived" }],
        });
        expect((await call("archive-collection", body)).status).toBe(409);
        expect(
            (
                await call("restore-collection-version", {
                    ...coordinate,
                    version: "1.0.0",
                    namespaceRevision: 1,
                    expectedRevision: 1,
                })
            ).status,
        ).toBe(200);
        expect(
            (await call("archive-state", { ...coordinate, namespaceRevision: 1 }, other.token, "QUERY")).status,
        ).toBe(409);
        await application.namespaces.transfer(owner.accountId, "publisher", 1, other.accountId);
        expect((await call("archive-collection", { ...body, expectedRevision: 2 })).status).toBe(409);
        expect(
            (await call("archive-collection", { ...body, namespaceRevision: 2, expectedRevision: 2 }, other.token))
                .status,
        ).toBe(200);
    } finally {
        await application.close();
        await f.close();
    }
});

test("independent repositories cannot restore or read each other's archived state", async () => {
    const left = await fixture();
    const right = await fixture();
    try {
        await left.add();
        await right.add();
        await left.lifecycle.change({ ...coordinate, expectedRevision: 0, reason: "Left only" }, true);
        expect((await right.lifecycle.get(coordinate)).collection.status).toBe("active");
        await expect(right.lifecycle.change({ ...coordinate, expectedRevision: 0 }, false)).rejects.toThrow(
            "restorable",
        );
        expect((await left.lifecycle.get(coordinate)).collection.status).toBe("archived");
    } finally {
        await left.close();
        await right.close();
    }
});
