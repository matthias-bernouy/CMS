import { CollectionPreparationError, PreparationQuotaError } from "repository/repository/authoring/preparations/errors";
import type { AuthoringService } from "repository/application/authoring/interfaces/AuthoringServices";
/** An invalid authored candidate remains a successful diagnostic result, without publishing anything. */
export async function prepareCandidate(
    authoring: AuthoringService,
    kind: "collection" | "contract" | "provider-manifest" | "workflow",
    sourceJson: string,
) {
    try {
        const result =
            kind === "collection"
                ? await authoring.prepare(sourceJson)
                : await authoring.prepareArtifact(kind, sourceJson);
        return { valid: true as const, ...result };
    } catch (error) {
        if (!(error instanceof CollectionPreparationError)) {
            throw error;
        }
        return {
            valid: false as const,
            ...(error instanceof PreparationQuotaError
                ? {
                      quota: {
                          scope: "instance" as const,
                          limit: error.limit,
                          count: error.count,
                          listCapability: "list-preparations" as const,
                          discardCapability: "discard-preparation" as const,
                      },
                  }
                : {}),
            diagnostics: error.diagnostics ?? [
                { code: `${kind}.invalid`, severity: "error" as const, message: error.message },
            ],
        };
    }
}
