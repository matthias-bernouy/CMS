import { AccessError } from "@bernouy/auth/management";
import { RepositoryCapabilityError } from "@bernouy/repository/repository/capabilities";
import type { RepositoryNamespaces } from "@bernouy/repository/repository/namespaces";

/** Preserve the Repository ownership fence while reporting its business refusal through Access. */
export function repositoryAccountDeletionGuard(namespaces: Pick<RepositoryNamespaces, "withoutOwnedNamespaces">) {
    const withoutOwnedNamespaces = namespaces.withoutOwnedNamespaces.bind(namespaces);
    return async (sub: string, deletion: () => Promise<void>): Promise<void> => {
        try {
            await withoutOwnedNamespaces(sub, deletion);
        } catch (error) {
            if (error instanceof RepositoryCapabilityError && error.code === "REJECTED") {
                throw new AccessError("PROTECTED_USER");
            }
            throw error;
        }
    };
}
