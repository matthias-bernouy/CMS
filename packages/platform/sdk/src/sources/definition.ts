import { implementFeature } from "ulvia-sdk/definitions/implementFeature";
import type { SourceDefinition, SourceImplementation, SourceServices, SourceFeature } from "./interfaces";
import type { FeatureServiceCompatibility } from "ulvia-sdk/interfaces/features";
import { sourceFeature } from "./feature";

export function defineSource<const Definition extends SourceDefinition>(
    definition: Definition & FeatureServiceCompatibility<NoInfer<SourceFeature<Definition>>>,
): Readonly<Definition> {
    const source = Object.freeze({
        ...definition,
        capabilities: Object.freeze([...definition.capabilities]),
        ...(definition.events === undefined ? {} : { events: Object.freeze([...definition.events]) }),
        requires: Object.freeze(definition.requires.map((requirement) => Object.freeze({ ...requirement }))),
    }) as Readonly<Definition>;
    sourceFeature(source);
    return source;
}

export function implementSource<const Source extends SourceDefinition>(
    source: Source,
): SourceImplementation<SourceServices<Source>>;
export function implementSource<const Source extends SourceDefinition, Dependencies>(
    source: Source,
    options: { readonly services: (dependencies: Dependencies) => SourceServices<Source> },
): SourceImplementation<Dependencies>;
export function implementSource(
    source: SourceDefinition,
    options: { readonly services?: (dependencies: never) => SourceServices<SourceDefinition> } = {},
): SourceImplementation<never> {
    const implementation = implementFeature(sourceFeature(source), {
        ...(options.services ? { services: options.services } : {}),
        requires: source.requires.map(({ sourceId: contractId, ...rest }) => ({ ...rest, contractId })),
        ...(source.delegation ? { delegation: source.delegation } : {}),
    });
    return Object.freeze({ source, implementation });
}
