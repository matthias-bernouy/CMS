import { expect, test } from "bun:test";
import { validateSchemaValue } from "@bernouy/ulvia-sources/language/schema";
import { sitePagesFixture, PAGE_FIELDS } from "./site-pages.fixture";

test("Gateway discovery exposes nullable system Page references on both site tools", async () => {
    const f = await sitePagesFixture();
    const update = f.admission.release.capabilities.find(({ id }) => id === "site.update")!;
    const get = f.admission.release.capabilities.find(({ id }) => id === "site.get")!;
    const input = update.input;
    for (const field of PAGE_FIELDS) {
        expect(input.properties[field]).toMatchObject({
            type: "object",
            nullable: true,
            properties: { pageId: { maxLength: 200 } },
            required: ["pageId"],
        });
        const schema = input.properties[field]!;
        expect(() => validateSchemaValue(schema, null)).not.toThrow();
        expect(() => validateSchemaValue(schema, { pageId: "selected" })).not.toThrow();
        expect(() => validateSchemaValue(schema, {})).toThrow();
        expect(() => validateSchemaValue(schema, { pageId: "selected", siteId: "foreign" })).toThrow();
        expect(() => validateSchemaValue(schema, { pageId: "x".repeat(201) })).toThrow();
        expect(JSON.stringify(get.output)).toContain(`"${field}"`);
    }
});

test("HTTP and Gateway share system Page selections and optimistic revisions", async () => {
    const f = await sitePagesFixture();
    const request = (body: unknown) =>
        new Request("https://site.test/.cms/call/ulvia/cms.content/site", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
        });
    const response = await f.http(request({ expectedRevision: 0, ...f.references }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ revision: 1, ...f.references });
    expect((await f.call("get")).body).toMatchObject({ output: { revision: 1, ...f.references } });
    const conflict = await f.http(request({ expectedRevision: 0, notFound: null }));
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ error: { code: "REVISION_CONFLICT" } });
    const malformed = await f.http(
        request({ expectedRevision: 1, login: { pageId: f.references.login!.pageId, siteId: "other" } }),
    );
    expect(malformed.status).toBe(400);
    expect(await f.repository.getSystemRevision()).toBe(1);
    expect((await f.repository.getSystem()).site.login).toEqual(f.references.login!);
    expect((await f.call("update", { expectedRevision: 1, login: null })).failed).toBeUndefined();
    const read = await f.http(new Request("https://site.test/.cms/call/ulvia/cms.content/site"));
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({ revision: 2, login: null, notFound: f.references.notFound });
});
