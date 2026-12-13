import type { BindingCapabilityResolver } from "@bernouy/content/page-document";
import { ContentValidationError } from "@bernouy/content";
import type { SvgCapabilityValidator } from "@bernouy/content";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import type { CatalogueSourceRouteResolver, SelectedSourceApi } from "@bernouy/cms-gateway/source";
import { compileHttpBinding, matchPathTemplate } from "@bernouy/ulvia-sources/language/bindings";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";

type Metadata = Pick<CatalogueSourceRouteResolver, "describe">;

/** Editing validates selected immutable APIs, including ancestors, without requiring a live remote runtime. */
export function selectedSourceCapabilityResolver(scope: SourceScope, metadata: Metadata): BindingCapabilityResolver {
    const describe = metadata.describe.bind(metadata);
    return async (values) => {
        const targets = values.map((value) => ({ ...value }));
        const found = new Map<string, SelectedSourceApi>();
        let head: string | undefined;
        const result = [];
        for (const target of targets) {
            let api = found.get(target.contractId);
            if (!api) {
                api = (await describe(scope, target.contractId)) ?? undefined;
                if (!api) {
                    throw unavailable(target.contractId, target.capabilityId);
                }
                const current = canonicalizeIJson(api.selectionState);
                if (head !== undefined && head !== current) {
                    throw new Error("Source selections changed during Page validation");
                }
                head = current;
                found.set(target.contractId, api);
            }
            const capability = api.capabilities.find(
                ({ definition }) => definition.id === target.capabilityId,
            )?.definition;
            if (!capability || capability.behavior.effect !== target.effect || capability.output.type === "binary") {
                throw unavailable(target.contractId, target.capabilityId);
            }
            result.push({
                contractId: target.contractId,
                capabilityId: target.capabilityId,
                output: capability.output,
                errors: capability.errors,
            });
        }
        return result;
    };
}

export function selectedSourceSvgValidator(scope: SourceScope, metadata: Metadata): SvgCapabilityValidator {
    const describe = metadata.describe.bind(metadata);
    return async (values) => {
        const targets = values.map((value) => ({ ...value }));
        const found = new Map<string, SelectedSourceApi>();
        let head: string | undefined;
        for (const target of targets) {
            let api = found.get(target.contractId);
            if (!api) {
                api = (await describe(scope, target.contractId)) ?? undefined;
                if (!api) {
                    throw unavailable(target.contractId, target.bindingPath);
                }
                const current = canonicalizeIJson(api.selectionState);
                if (head !== undefined && head !== current) {
                    throw new Error("Source selections changed during SVG validation");
                }
                head = current;
                found.set(target.contractId, api);
            }
            const match = api.capabilities
                .flatMap(({ definition }) =>
                    definition.bindings.flatMap((binding) =>
                        binding.transport === "http"
                            ? [{ definition, binding: compileHttpBinding(definition, binding) }]
                            : [],
                    ),
                )
                .find(
                    ({ binding }) =>
                        binding.method === "GET" && matchPathTemplate(binding.path, target.bindingPath) !== null,
                );
            const capability = match?.definition;
            const required = new Set(capability?.input.required);
            if (
                !match ||
                !capability ||
                capability.access !== "public" ||
                capability.behavior.effect !== "query" ||
                capability.behavior.sensitive ||
                capability.output.type !== "binary" ||
                capability.output.nullable === true ||
                !match.binding.response.contentTypes.includes("image/svg+xml") ||
                [...match.binding.query, ...match.binding.headers].some(({ property }) => required.has(property))
            ) {
                throw unavailable(target.contractId, target.bindingPath);
            }
        }
    };
}

function unavailable(sourceId: string, capabilityId: string) {
    return new ContentValidationError(
        "content",
        `Source capability ${sourceId}:${capabilityId} is unavailable for this document`,
    );
}
