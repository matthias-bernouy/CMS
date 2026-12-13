import type { Page, Scope, DraftScope } from "./types";

export const contentContract = "ulvia/cms.content";
export function isDraftScope(scope: Scope): scope is DraftScope {
    return !("mode" in scope);
}
export function checkScope(scope: Scope) {
    if (scope && typeof scope === "object" && "mode" in scope) {
        if (scope.mode !== "instance" || Object.keys(scope).length !== 1) {
            throw new Error("Invalid instance scope");
        }
        return;
    }
    if (
        !scope ||
        typeof scope !== "object" ||
        Object.keys(scope).some((key) => !["pageId", "fields"].includes(key)) ||
        typeof scope.pageId !== "string" ||
        scope.pageId.length > 200 ||
        !scope.pageId ||
        !Array.isArray(scope.fields) ||
        scope.fields.length > 3 ||
        new Set(scope.fields).size !== scope.fields.length ||
        scope.fields.some((field) => !["description", "title", "content"].includes(field))
    ) {
        throw new Error("Invalid task scope");
    }
}
export function authorizeCall(
    scope: DraftScope,
    contract: string,
    capability: string,
    input: Record<string, unknown>,
    observed?: Page,
) {
    checkScope(scope);
    if (
        contract !== contentContract ||
        !["pages.get", "pages.update"].includes(capability) ||
        input.id !== scope.pageId
    ) {
        throw new Error("Task policy refused this capability or page");
    }
    if (capability === "pages.get") {
        if (Object.keys(input).some((key) => key !== "id")) {
            throw new Error("Unexpected read input");
        }
        return;
    }
    if (!observed || observed.id !== scope.pageId || observed.visible || input.expectedRevision !== observed.revision) {
        throw new Error("Read the current draft and use its observed revision before editing");
    }
    const changed = Object.keys(input).filter((key) => !["id", "expectedRevision"].includes(key));
    if (!changed.length || changed.some((key) => !scope.fields.includes(key))) {
        throw new Error("Task policy refused an ungranted field");
    }
    for (const key of changed) {
        const maximum = key === "content" ? 65536 : key === "title" ? 70 : 200;
        if (typeof input[key] !== "string" || input[key].length > maximum || (key === "title" && !input[key])) {
            throw new Error("Invalid field value");
        }
    }
}
export function verifyUpdate(before: Page, after: Page, input: Record<string, unknown>) {
    for (const key of ["id", "path", "visible", "title", "description", "content", "tags"] as const) {
        const expected = Object.hasOwn(input, key) ? input[key] : before[key];
        if (JSON.stringify(after[key]) !== JSON.stringify(expected)) {
            throw new Error(`Independent read-back failed for ${key}`);
        }
    }
}
