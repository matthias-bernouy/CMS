import { createRepositoryOperationQueries, createAuthoringOperationQueries } from "./publicationOperations";
import { createInstallationOperationQueries } from "./installations/operations";
import { repositoryAccountResolver } from "./repository";
import { createContentContributions } from "./content";
import type {
    UlviaProviderDependencies,
    UlviaProviderGateway,
    UlviaProviderManagement,
    UlviaProviderFeatureServices,
} from "../../../ports/index";
import type { CollectionSources } from "../../installations/sources/index";
import type { ProviderOperationExecutor } from "../../../operations/ProviderOperationExecutor";

/** Prepare business adapters independently of an aggregate receiver or its wire protocol. */
export function prepareOfficialSourceServices(
    dependencies: UlviaProviderDependencies,
    gateway: UlviaProviderGateway | undefined,
    operations?: ProviderOperationExecutor,
    providerManagement?: UlviaProviderManagement,
    collectionSources?: CollectionSources,
): UlviaProviderFeatureServices {
    return {
        ...dependencies,
        governance: gateway,
        gateway,
        management: providerManagement,
        sources: collectionSources,
        discovery: dependencies.repositoryDiscovery,
        authoringAuthority: gateway
            ? {
                  administrator: async (actor: { providerId: string; subjectId: string }) => {
                      const sub = await gateway.identities.resolve({ providerId: actor.providerId }, actor.subjectId);
                      return Boolean(sub && (await gateway.administrators.get(sub)).enabled);
                  },
              }
            : undefined,
        authoringOperations: operations ? createAuthoringOperationQueries(operations) : undefined,
        repositoryOperations: operations ? createRepositoryOperationQueries(operations) : undefined,
        operations: operations ? createInstallationOperationQueries(operations) : undefined,
        resolveRepositoryAccount:
            dependencies.resolveRepositoryAccount ?? (gateway ? repositoryAccountResolver(gateway) : undefined),
        contributions: dependencies.collections ? createContentContributions(dependencies) : undefined,
    };
}
