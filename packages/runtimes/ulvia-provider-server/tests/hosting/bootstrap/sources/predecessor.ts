import { composeAccountTemplates } from "../../../../src/runtime/authentication/templates/compose";
import { ProviderConnections } from "@bernouy/cms-gateway/provider/node";
import { ProviderInstanceHost } from "../../../../src/runtime/instances/composition/ProviderInstanceHost";
import { createInstanceProvisioningTarget } from "../../../../src/runtime/instances/instanceProvisioning";
import type { ProviderInstanceRecord } from "@bernouy/ulvia-provider";

/** Seed the pre-cutover local database only for explicit offline migration tests. */
export class PredecessorFixtureHost extends ProviderInstanceHost {
    constructor(...args: ConstructorParameters<typeof ProviderInstanceHost>) {
        super(...args);
        const [env, credentials, , , , , bootstrap] = args;
        this.target = async (instance: ProviderInstanceRecord) => {
            const lease = await this.open(instance);
            return {
                ...createInstanceProvisioningTarget({
                    instance,
                    composition: {
                        ...lease.resource,
                        initializeAccountTemplates: composeAccountTemplates(
                            lease.resource.stores,
                            lease.resource.gateway,
                            new ProviderConnections(lease.resource.stores.providerConnections, this.transport?.network),
                            instance.id,
                        ).initialize,
                    },
                    env,
                    credentials,
                    providerSource: bootstrap.providers,
                    installAccountTemplates: true,
                }),
                release: lease.release,
            };
        };
    }
}
