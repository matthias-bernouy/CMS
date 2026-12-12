import { implementFeature } from "ulvia-sdk/definitions/implementFeature";
import type {
    SourceDefinition,
    SourceImplementation,
    SourceServices,
    SourceFeature,
    SourceHandlerFactories,
} from "./interfaces";
import type { FeatureServiceCompatibility } from "ulvia-sdk/interfaces/features";
import { sourceFeature } from "./feature";
import { assertDefaultSourcePolicy } from "./policy";
import { sourceDelegationToExecution } from "@bernouy/ulvia-sources/execution";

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
export function implementSource<const Source extends SourceDefinition, Dependencies>(
    source: Source,
    options: {
        readonly handlers: SourceHandlerFactories<NoInfer<Source>, Dependencies> &
            Readonly<Record<string, (dependencies: Dependencies) => unknown>>;
    },
): SourceImplementation<Dependencies>;
export function implementSource(
    source: SourceDefinition,
    options: {
        readonly services?: (dependencies: never) => SourceServices<SourceDefinition>;
        readonly handlers?: Readonly<Record<string, (dependencies: never) => unknown>>;
    } = {},
): SourceImplementation<never> {
    if (options.handlers && options.services) {
        throw new TypeError("Alternative Source handlers own their dependency projection");
    }
    const policy = {
        requires: source.requires.map(({ sourceId: contractId, ...rest }) => ({ ...rest, contractId })),
        ...(source.delegation ? { delegation: sourceDelegationToExecution(source.delegation) } : {}),
    };
    const feature = sourceFeature(source);
    if (!options.handlers) {
        assertDefaultSourcePolicy(source);
    }
    const implementation = options.handlers
        ? Object.freeze({ ...policy, feature, handlers: Object.freeze({ ...options.handlers }) })
        : implementFeature(feature, { ...policy, ...(options.services ? { services: options.services } : {}) });
    return Object.freeze({ source, implementation });
}
