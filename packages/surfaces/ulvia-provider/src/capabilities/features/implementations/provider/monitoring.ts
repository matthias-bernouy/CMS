import { implementFeature } from "@bernouy/ulvia-sdk";
import { monitoringFeature } from "@bernouy/monitoring/feature";
import type { UlviaProviderFeatureServices } from "../../../../ports/index";

export const monitoringImplementation = implementFeature(monitoringFeature, {
    services: (dependencies: UlviaProviderFeatureServices) => {
        if (!dependencies.monitoring) {
            throw new TypeError("Monitoring requires injected Control authority, journal readers and telemetry");
        }
        return { monitoring: dependencies.monitoring };
    },
});
