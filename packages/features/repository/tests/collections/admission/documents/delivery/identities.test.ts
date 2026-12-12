import { expect, test } from "bun:test";
import { setup, request } from "./fixture";
import { blocScriptPath } from "repository/collections/delivery/rendering/paths";

test("presentation delivery and export support the full admitted 512-character Bloc identity", async () => {
    const { source, handler, path } = await setup((source) => {
        const previous = source.blocs[0].id;
        const id = previous + "x".repeat(512 - previous.length);
        const transformed = JSON.parse(JSON.stringify(source), (_key, value) =>
            typeof value === "string"
                ? value === previous
                    ? id
                    : value.replaceAll(`cms-bloc="${previous}"`, `cms-bloc="${id}"`)
                : value,
        );
        transformed.blocs = [transformed.blocs[0]];
        transformed.examples = [transformed.examples[0]];
        delete transformed.exports;
        return transformed;
    });
    const id = source.blocs[0].id;
    expect(id).toHaveLength(512);
    const url = path("presentations", id);
    expect(url.split("/").at(-1)!.length).toBeLessThan(255);
    const response = await handler(request(url));
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain(id);
    for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
        expect(match[1]!.split("/").at(-1)!.length).toBeLessThan(255);
        expect((await handler(new Request(new URL(match[1]!, `https://site.test${url}`)))).status).toBe(200);
    }
    expect(blocScriptPath(id).split("/").at(-1)!.length).toBeLessThan(255);
});
