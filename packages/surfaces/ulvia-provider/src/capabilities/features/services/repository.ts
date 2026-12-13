import type { RepositoryActor } from "@bernouy/repository/features/repository";
import type { UlviaProviderGateway } from "../../../ports/index";
import { ProviderCapabilityDispatchError } from "../../../dispatch/registry";

/** Resolve an authenticated Provider alias; application input never chooses the account. */
export function repositoryAccountResolver(gateway: {
    identities: Pick<UlviaProviderGateway["identities"], "resolve">;
}) {
    const resolve = gateway.identities.resolve.bind(gateway.identities);
    return async (context: RepositoryActor): Promise<string> => {
        if (!context.subjectId) {
            throw new ProviderCapabilityDispatchError("ACTOR_UNAVAILABLE", 403);
        }
        const accountId = await resolve({ providerId: context.providerId }, context.subjectId);
        if (!accountId) {
            throw new ProviderCapabilityDispatchError("ACTOR_UNAVAILABLE", 403);
        }
        return accountId;
    };
}
