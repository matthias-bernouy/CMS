import { AccountEmailTemplates } from "@bernouy/auth/email-templates";
import type { ProviderStores } from "../../../stores/providerStores";
import type { createNativeSourceGateway } from "../../../gateway/native/sources";
import type { SourceMachineCallerOptions } from "../../../gateway/native/sources/caller/interfaces";
import type { SourceReference } from "@bernouy/ulvia-sources";
import { parseSourceReference } from "@bernouy/ulvia-sources/runtime";
import { createSourceMachineCaller } from "../../../gateway/native/sources/caller/machine";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { officialSourceIdentity } from "../../../instances/system/execution/sources/identity";
import { selectedAccountEmailer } from "../delivery";
import { initializeAccountTemplates } from "../initialize";
import { nativeAccountTemplateClient } from "./client";

/** Ordinary native Access uses Source machine grants for Templates and Emailer execution. */
export function composeNativeAccountTemplates(
    stores: ProviderStores,
    gateway: Awaited<ReturnType<typeof createNativeSourceGateway>>,
    options: SourceMachineCallerOptions,
    supported: readonly SourceReference[],
) {
    const receiver = Object.freeze({ ...options.receiver });
    const code = supported.map(parseSourceReference);
    const client = nativeAccountTemplateClient(gateway.scope, gateway.routes, createSourceMachineCaller(options));
    const owned = (sourceId: string, value: Awaited<ReturnType<typeof gateway.routes.resolve>>) => {
        if (!value) {
            return false;
        }
        const installed = value.installation.installation;
        const runtime = officialSourceIdentity({ ...gateway.scope, sourceId, installationId: installed.id });
        return (
            installed.authorityId === receiver.authorityId &&
            installed.endpoint === receiver.endpoint &&
            installed.accountId === receiver.accountId &&
            installed.runtimeInstanceId === runtime.runtimeInstanceId &&
            code.some(
                (pin) =>
                    pin.sourceId === sourceId &&
                    canonicalizeIJson(pin) === canonicalizeIJson(installed.approval.source),
            )
        );
    };
    return {
        accountEmailTemplates: new AccountEmailTemplates(stores.accountEmailConfiguration, client.templates),
        emailer: selectedAccountEmailer(client.call, async () => {
            const selected = await gateway.routes.resolve(gateway.scope, "ulvia/cms.emailer");
            if (!selected) {
                throw new Error("Selected Emailer Source is unavailable");
            }
            // This local configuration hint remains a composition port until independent Emailer runtime extraction.
            return owned("ulvia/cms.emailer.smtp", selected) ? stores.emailer.isEnabled() : true;
        }),
        initialize: async (checkpoint: () => void) => {
            if (await stores.accountEmailConfiguration.read()) {
                return;
            }
            if (
                !owned(
                    "ulvia/cms.email-templates",
                    await gateway.routes.resolve(gateway.scope, "ulvia/cms.email-templates"),
                )
            ) {
                throw new Error("Default account templates require the code-owned Templates Source");
            }
            await initializeAccountTemplates(
                stores.accountEmailConfiguration,
                stores.emailTemplates,
                await client.source(),
                checkpoint,
            );
        },
    };
}
