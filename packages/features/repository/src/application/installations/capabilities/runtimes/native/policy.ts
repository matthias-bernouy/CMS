import type { InstallationServices } from "repository/application/installations/interfaces/services";
import { InstallationError } from "repository/application/installations/core/errors";
export function sourceAdministration(services: InstallationServices) {
    if (!services.sourceAdministration) {
        throw new InstallationError("CORE_UNAVAILABLE");
    }
    return services.sourceAdministration;
}
