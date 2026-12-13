import type { ProviderStores } from "../../../stores/providerStores";
import type { createNativeSourceGateway } from "../../../gateway/native/sources";
import type { SourceMachineCallerOptions } from "../../../gateway/native/sources/caller/interfaces";
import { formsRuntime } from "../runtime";
import { nativeFormsPrincipal } from "./principal";
import { nativeFormsEvents } from "./events";

export function composeNativeForms(
    stores: ProviderStores,
    gateway: Awaited<ReturnType<typeof createNativeSourceGateway>>,
    machine: SourceMachineCallerOptions,
) {
    return formsRuntime(stores, nativeFormsPrincipal(machine), (repository) =>
        nativeFormsEvents(gateway, machine, repository),
    );
}
