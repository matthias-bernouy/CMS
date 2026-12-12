import { ProviderCapabilityDispatchError } from "@bernouy/cms-gateway/provider/server";
import type { ProviderRoute } from "@bernouy/cms-gateway/provider/server";
import type { CapabilityDefinition, CapabilityErrorDefinition } from "@bernouy/ulvia-sources/language";
import { validateSchemaValue, projectSchemaValue } from "@bernouy/ulvia-sources/language/schema";
import type { CapabilityFailure } from "ulvia-sdk/definitions/errors";
import type { ProviderRegistrationOptions, CapabilityFailurePresentationContext } from "ulvia-sdk/interfaces/runtime";

/** The admitted binding owns status selection; a host may format only the declared payload and presentation. */
export function presentCapabilityFailure(
    failure: CapabilityFailure,
    capability: CapabilityDefinition,
    route: ProviderRoute,
    options: ProviderRegistrationOptions,
    invocation: CapabilityFailurePresentationContext["invocation"],
    retainedErrors?: readonly CapabilityErrorDefinition[],
): ProviderCapabilityDispatchError {
    const declaration = capability.errors.find(({ code }) => code === failure.code);
    if (!declaration) {
        throw new TypeError("Handler threw an undeclared capability error");
    }
    const source = retainedErrors?.find(({ code }) => code === failure.code) ?? declaration;
    const validate = (output: unknown) => {
        if (source.output) {
            validateSchemaValue(source.output, output);
        } else if (output !== undefined) {
            throw new TypeError("Undeclared capability error payload");
        }
    };
    validate(failure.output);
    const status = route.capability.binding.response.errorStatuses[failure.code];
    if (status === undefined) {
        throw new TypeError("Capability error has no admitted HTTP status");
    }
    const formatted = options.formatCapabilityFailure?.(failure, { contractId: route.contractId, status, invocation });
    if (formatted) {
        validate(formatted.output);
    }
    const output = formatted ? formatted.output : failure.output;
    const projected = retainedErrors && declaration.output ? projectSchemaValue(declaration.output, output) : output;
    if (retainedErrors && declaration.output) {
        validateSchemaValue(declaration.output, projected);
    }
    return new ProviderCapabilityDispatchError(
        failure.code,
        status,
        failure.code,
        formatted?.responseHeaders ?? {},
        projected,
        formatted?.reason,
    );
}
