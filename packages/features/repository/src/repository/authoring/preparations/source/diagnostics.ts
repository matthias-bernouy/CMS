import { CollectionValidationError } from "repository/collections/core/errors";
import { CollectionSourceValidationError } from "repository/collections/tooling/diagnostics/source";
import { CollectionAuthoringValidationError } from "repository/collections/tooling/authoring/source";
import { CollectionPublicationBuildError } from "repository/repository/core/publicationDiagnostics";
import type { PublicationDiagnostic } from "repository/application/schemas/publicationDiagnostic";
import { SourceTreeValidationError } from "repository/repository/authoring/sourceTree";
import type { AuthoringSourceSnapshot } from "repository/repository/authoring/snapshot";

/** Only known authored validation errors become public refusals. Unknown failures propagate. */
export function sourceCompilationFailure(
    cause: unknown,
    directory: string,
    snapshot?: AuthoringSourceSnapshot,
): Error | undefined {
    let code: PublicationDiagnostic["code"] = "compilation_failed";
    let issues: NonNullable<PublicationDiagnostic["issues"]>;
    if (cause instanceof CollectionSourceValidationError) {
        issues = [{ code: cause.rule, message: cause.message, ...(cause.path ? { path: cause.path } : {}) }];
    } else if (cause instanceof SourceTreeValidationError) {
        issues = [{ code: "collection.source.tree", message: cause.message }];
    } else if (cause instanceof CollectionValidationError) {
        code = "validation_failed";
        const path = validationSourcePath(cause.path, snapshot);
        issues = [{ code: cause.code, message: cause.message, attribute: cause.path, ...(path ? { path } : {}) }];
    } else if (cause instanceof CollectionAuthoringValidationError) {
        code = "validation_failed";
        issues = cause.diagnostics.slice(0, 3).map((issue) => ({
            code: issue.code,
            message: issue.message,
            ...(issue.location?.path
                ? {
                      path:
                          /^examples\/[a-zA-Z0-9_./-]+\/document\.html/u.exec(issue.location.path)?.[0] ??
                          issue.location.path,
                  }
                : {}),
            ...(issue.location?.attribute ? { attribute: issue.location.attribute } : {}),
        }));
    } else {
        return undefined;
    }
    const bounded = issues.map((issue) => ({
        code: issue.code,
        message: publicMessage(issue.message, directory),
        ...(issue.path &&
        /^[a-zA-Z0-9_-][a-zA-Z0-9._-]*(?:\/[a-zA-Z0-9_-][a-zA-Z0-9._-]*)*$/u.test(issue.path) &&
        issue.path.length <= 256
            ? { path: issue.path }
            : {}),
        ...(issue.attribute
            ? {
                  attribute: issue.attribute
                      .replace(/[\x00-\x1f\x7f]/gu, " ")
                      .slice(0, 256)
                      .toWellFormed(),
              }
            : {}),
    }));
    while (new TextEncoder().encode(JSON.stringify(bounded)).byteLength > 2400) {
        bounded.pop();
    }
    return new CollectionPublicationBuildError({ code, issues: bounded }, cause);
}

function publicMessage(message: string, directory: string): string {
    let text = message
        .replaceAll(directory, "<sources>")
        .replace(/\/[^\s:]*cms-collection-bloc-[^\s/:]+\//gu, "")
        .replace(/[\x00-\x1f\x7f]/gu, " ")
        .slice(0, 512)
        .toWellFormed();
    while (new TextEncoder().encode(text).byteLength > 768) {
        text = text.slice(0, -1).toWellFormed();
    }
    return text;
}

function validationSourcePath(attribute: string, snapshot?: AuthoringSourceSnapshot): string | undefined {
    const bloc = /^\$\.blocs\[(\d+)\](?:\.(markup|style|runtime|settings))?/u.exec(attribute);
    if (!bloc || !snapshot) {
        return undefined;
    }
    const definitions = snapshot.files
        .filter((file) => file.path.startsWith("blocs/") && file.path.endsWith("/definition.json"))
        .flatMap((file) => {
            try {
                const value = JSON.parse(file.content);
                return typeof value?.id === "string" ? [{ path: file.path, id: value.id as string }] : [];
            } catch {
                return [];
            }
        })
        .sort((left, right) => left.id.localeCompare(right.id));
    const source = definitions[Number(bloc[1])]?.path;
    if (!source) {
        return undefined;
    }
    const suffix =
        bloc[2] === "markup"
            ? "markup.html"
            : bloc[2] === "style"
              ? "style.css"
              : bloc[2] === "runtime"
                ? "bloc.ts"
                : "definition.json";
    return source.replace(/definition\.json$/u, suffix);
}
