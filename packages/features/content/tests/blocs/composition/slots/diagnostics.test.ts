import { expect, test } from "bun:test";
import { ContentValidationError } from "@bernouy/content";
import { mapContentError } from "content/application/capabilities/mapError";
import { pagesCreate } from "content/application/capabilities/pages/commands/create";
import { siteBlocsPublish } from "content/application/capabilities/site/blocs/publish";
import { validateBlocDocument } from "@bernouy/content/page-document";
import { component, navTag, setup } from "./fixtures";

test("slot refusals preserve their rule and location in public capability errors", async () => {
    const { repository } = await setup();
    const pageError = await repository
        .insertPage("/bad", "Bad", '<div cms-bloc="fixture-sidebar-shell"></div>')
        .catch((cause: unknown) => cause);
    expect(pageError).toBeInstanceOf(ContentValidationError);
    expect((pageError as Error).message).toContain('slot "nav" requires at least 4');
    expect(mapContentError(pageError, pagesCreate)).toMatchObject({
        code: "INVALID_PAGE",
        output: {
            message: "Content validation failed. Correct the reported diagnostics before retrying.",
            diagnostics: expect.arrayContaining([
                expect.objectContaining({
                    severity: "error",
                    location: expect.objectContaining({ path: expect.any(String) }),
                }),
            ]),
        },
    });
    const blocError = new ContentValidationError("fixedContent", 'slot "nav" requires at least 4 item(s)');
    expect(mapContentError(blocError, siteBlocsPublish)).toMatchObject({
        code: "INVALID_SITE_BLOC",
        output: {
            message: "Content validation failed. Correct the reported diagnostics before retrying.",
            diagnostics: expect.arrayContaining([
                expect.objectContaining({
                    severity: "error",
                    location: expect.objectContaining({ path: expect.any(String) }),
                }),
            ]),
        },
    });
});

test("fixed template validation uses the declared forwarding cardinality", () => {
    const owner = {
        ...component("site-forwarding", { kind: "composition" }),
        root: { accepts: ["div" as const] },
        slots: { content: { accepts: [{ kind: "component" as const, tag: navTag }], min: 2, max: 3 } },
        fixedContent: '<div cms-bloc="fixture-content"><slot name="content" slot="content"></slot></div>',
    };
    const content = {
        id: "fixture-content",
        kind: "component" as const,
        root: { accepts: ["div" as const] },
        slots: owner.slots,
    };
    expect(() => validateBlocDocument(owner, [content])).not.toThrow();
});
