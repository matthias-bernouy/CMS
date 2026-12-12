import { describe, expect, test } from "bun:test";
import { compileHttpBinding } from "@bernouy/ulvia-sources/language/bindings";
import { capability, objectSchema } from "../../../../../../platform/sources/tests/language/support/fixtures";

describe("HTTP method and capability effect", () => {
    test("requires queries for GET and QUERY independently of idempotency", () => {
        for (const method of ["GET", "QUERY"]) {
            for (const idempotency of ["keyed", "natural", "none"]) {
                expect(() =>
                    compileHttpBinding(
                        capability({
                            behavior: { sensitive: false, effect: "command", execution: "sync", idempotency },
                            input: objectSchema({}),
                            output: { type: "null" },
                            bindings: [
                                {
                                    id: "http",
                                    transport: "http",
                                    method,
                                    path: "/v1/items",
                                    response: {
                                        successStatuses: [200],
                                        contentTypes: ["application/json"],
                                    },
                                },
                            ],
                        }),
                    ),
                ).toThrow(`${method} capabilities must be queries`);
            }
        }
    });

    test("rejects POST queries", () => {
        expect(() =>
            compileHttpBinding(
                capability({
                    behavior: { sensitive: false, effect: "query", execution: "sync" },
                }),
            ),
        ).toThrow("query capabilities must use GET or QUERY");
    });

    test("requires QUERY to carry a structured JSON body", () => {
        expect(() =>
            compileHttpBinding(
                capability({
                    behavior: { sensitive: false, effect: "query", execution: "sync" },
                    input: objectSchema({}),
                    bindings: [
                        {
                            id: "http",
                            transport: "http",
                            method: "QUERY",
                            path: "/v1/items",
                            response: { successStatuses: [200], contentTypes: ["application/json"] },
                        },
                    ],
                }),
            ),
        ).toThrow("QUERY capabilities require a JSON body");
        expect(
            compileHttpBinding(
                capability({
                    behavior: { sensitive: false, effect: "query", execution: "sync" },
                    input: objectSchema({ id: { type: "string", maxLength: 20 } }, ["id"]),
                    bindings: [
                        {
                            id: "http",
                            transport: "http",
                            method: "QUERY",
                            path: "/v1/items",
                            input: { body: true },
                            response: { successStatuses: [200], contentTypes: ["application/json"] },
                        },
                    ],
                }),
            ).method,
        ).toBe("QUERY");
    });

    test("rejects declared HEAD bindings", () => {
        expect(() =>
            compileHttpBinding(
                capability({
                    behavior: { sensitive: false, effect: "query", execution: "sync" },
                    input: objectSchema({}),
                    output: { type: "null" },
                    bindings: [
                        {
                            id: "http",
                            transport: "http",
                            method: "HEAD",
                            path: "/v1/items",
                            response: { successStatuses: [200], contentTypes: [] },
                        },
                    ],
                }),
            ),
        ).toThrow('unsupported HTTP method "HEAD"');
    });

    test("allows an empty string path value with an unambiguous encoding", () => {
        const compiled = compileHttpBinding(
            capability({
                behavior: { sensitive: false, effect: "query", execution: "sync" },
                input: objectSchema({ id: { type: "string", maxLength: 20 } }, ["id"]),
                bindings: [
                    {
                        id: "http",
                        transport: "http",
                        method: "GET",
                        path: "/v1/items/{id}",
                        input: { path: { id: "id" } },
                        response: { successStatuses: [200], contentTypes: ["application/json"] },
                    },
                ],
            }),
        );
        expect(compiled.pathParameters).toEqual([{ encoding: "uri-component", property: "id", wireName: "id" }]);
    });
});
