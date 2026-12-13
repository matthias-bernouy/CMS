import { expect, test } from "bun:test";
import { AccessError } from "@bernouy/auth/management";
import { RepositoryCapabilityError } from "@bernouy/repository/repository/capabilities";
import { repositoryAccountDeletionGuard } from "../../../src/runtime/stores/repository/accountDeletion";

test("Repository account deletion maps only ownership refusals to the Access business error before any mutation", async () => {
    let mutations = 0;
    for (const error of [
        new RepositoryCapabilityError("REJECTED"),
        new RepositoryCapabilityError("CORE_UNAVAILABLE"),
        new RepositoryCapabilityError("NOT_FOUND"),
        new Error("private storage failure"),
    ]) {
        const guard = repositoryAccountDeletionGuard({
            withoutOwnedNamespaces: async (sub) => {
                expect(sub).toBe("owner-account");
                throw error;
            },
        });
        const failure = await guard("owner-account", async () => {
            mutations++;
        }).catch((error) => error);
        if (error instanceof RepositoryCapabilityError && error.code === "REJECTED") {
            expect(failure).toBeInstanceOf(AccessError);
            expect(failure.code).toBe("PROTECTED_USER");
        } else {
            expect(failure).toBe(error);
        }
    }
    expect(mutations).toBe(0);
});

test("the account deletion adapter retains the exact ownership fence through mutation and captures its method", async () => {
    let locked = false;
    const port = {
        withoutOwnedNamespaces: async <T>(_sub: string, action: () => Promise<T>) => {
            locked = true;
            try {
                return await action();
            } finally {
                locked = false;
            }
        },
    };
    const guard = repositoryAccountDeletionGuard(port);
    port.withoutOwnedNamespaces = async () => {
        throw new Error("Changed method must not run");
    };
    let mutations = 0;
    await guard("owner-account", async () => {
        expect(locked).toBe(true);
        mutations++;
    });
    expect(mutations).toBe(1);
    expect(locked).toBe(false);
});
