import { implementFeature } from "@bernouy/ulvia-sdk";
import { accessFeature } from "@bernouy/auth/feature";
import type { UlviaProviderFeatureServices } from "../../../../ports/index";

export const accessImplementation = implementFeature(accessFeature, {
    services: (dependencies: UlviaProviderFeatureServices) => {
        const {
            accountEventProfiles,
            accountEmailTemplates,
            users,
            credentials,
            pats,
            authentication,
            accountLifecycle,
            governance,
            withUserDeletion,
        } = dependencies;
        if (
            !accountEmailTemplates ||
            !users ||
            !credentials ||
            !pats ||
            !authentication ||
            !accountLifecycle ||
            !governance
        ) {
            throw new TypeError("Access requires injected account, authentication and governance services");
        }
        return {
            accountEventProfiles,
            accountEmailTemplates,
            users,
            credentials,
            pats,
            authentication,
            accountLifecycle,
            governance,
            withUserDeletion,
        };
    },
    requires: [
        { contractId: "ulvia/cms.events", versionRange: "^1.0.0", capabilityId: "events.publish", optional: false },
        {
            contractId: "ulvia/cms.email-templates",
            versionRange: "^2.0.0",
            capabilityId: "templates.render",
            optional: false,
        },
        {
            contractId: "ulvia/cms.email-templates",
            versionRange: "^2.0.0",
            capabilityId: "templates.get-version",
            optional: false,
        },
        { contractId: "ulvia/cms.emailer", versionRange: "^1.0.0", capabilityId: "emailer.send", optional: false },
    ],
});
