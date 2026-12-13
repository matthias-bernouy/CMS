import { EmailDeliveryDisabledError } from "@bernouy/email";
import type { AccountTemplateClient } from "@bernouy/auth/email-templates";
import { z } from "@bernouy/ulvia-sdk";
import { contentSchema, renderedSchema } from "@bernouy/email-templates/schemas";
import { sourceTargetPin } from "@bernouy/cms-gateway/source";
import type { SourceGatewayRouteResolver } from "@bernouy/cms-gateway/source";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import type { createSourceMachineCaller } from "../../../gateway/native/sources/caller/machine";
import { templateServiceIdentity } from "../identity";
import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";

const templatesId = "ulvia/cms.email-templates";
/** Templates and Emailer execute through native Source authority; stored associations require an exact stable service identity. */
export function nativeAccountTemplateClient(
    scope: SourceScope,
    resolver: SourceGatewayRouteResolver,
    caller: ReturnType<typeof createSourceMachineCaller>,
) {
    const realm = Object.freeze({ instanceId: scope.instanceId, siteId: scope.siteId });
    const resolve = resolver.resolve.bind(resolver);
    const invoke = caller.invoke.bind(caller);
    const route = async (id: string) => {
        const selected = await resolve(realm, id);
        if (!selected) {
            throw new Error("Required selected email Source is unavailable");
        }
        return selected;
    };
    const identity = (selected: Awaited<ReturnType<typeof route>>) => {
        const value = selected.installation.installation;
        return templateServiceIdentity({
            installationId: value.id,
            endpoint: value.endpoint,
            accountId: value.accountId,
            instanceId: value.runtimeInstanceId,
        });
    };
    const call = async (sourceId: string, capabilityId: string, input: unknown, source?: string) => {
        const body = deepFreeze(parseStrictJson(canonicalizeIJson(input, 64), 64 * 1024 * 1024, 64));
        const selected = await route(sourceId);
        if (source !== undefined && source !== identity(selected)) {
            throw new Error("Selected Templates Source changed; explicit reassociation required");
        }
        const result = await invoke(sourceId, capabilityId, body, {
            authority: "source",
            expectedTarget: sourceTargetPin(selected),
            ...(capabilityId === "emailer.send" ? { idempotencyKey: crypto.randomUUID() } : {}),
        });
        if (
            sourceId === "ulvia/cms.emailer" &&
            capabilityId === "emailer.send" &&
            result.kind === "declared-error" &&
            result.errorCode === "EMAIL_DISABLED"
        ) {
            throw new EmailDeliveryDisabledError();
        }
        if (result.kind !== "success") {
            throw new Error("Selected email Source refused the request");
        }
        return result.output;
    };
    const templates: AccountTemplateClient = {
        source: async () => identity(await route(templatesId)),
        describe: async (binding) =>
            z
                .object({ archived: z.boolean(), content: contentSchema })
                .parse(
                    await call(
                        templatesId,
                        "templates.get-version",
                        { id: binding.id, version: binding.version },
                        binding.source,
                    ),
                ),
        render: async (binding, values) =>
            renderedSchema.parse(
                await call(
                    templatesId,
                    "templates.render",
                    { id: binding.id, version: binding.version, values },
                    binding.source,
                ),
            ),
    };
    return { templates, call, source: templates.source };
}
