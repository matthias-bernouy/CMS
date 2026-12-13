import { formsFeature } from "@bernouy/forms/feature";
import { implementFeature } from "@bernouy/ulvia-sdk";
import { smtpEmailerFeature } from "@bernouy/email-smtp/feature";

import type { UlviaProviderFeatureServices } from "../../../../ports/index";

export const smtpEmailerImplementation = implementFeature(smtpEmailerFeature, {
    services: (dependencies: UlviaProviderFeatureServices) => {
        if (!dependencies.emailer) {
            throw new TypeError("SMTP Emailer requires an injected emailer service");
        }
        return { emailer: dependencies.emailer };
    },
    requires: ["secrets.create", "secrets.get-metadata-by-name", "secrets.resolve", "secrets.rotate"].map(
        (capabilityId) => ({
            contractId: "ulvia/cms.secrets",
            versionRange: "^1.0.0",
            capabilityId,
            optional: false,
        }),
    ),
});

export const formsImplementation = implementFeature(formsFeature, {
    services: (dependencies: UlviaProviderFeatureServices) => {
        if (!dependencies.formsServices) {
            throw new TypeError("Forms requires injected services");
        }
        return dependencies.formsServices;
    },
    requires: [
        { contractId: "ulvia/cms.events", capabilityId: "events.publish", versionRange: "^1.0.0", optional: false },
        { contractId: "ulvia/cms.events", capabilityId: "initiators.capture", versionRange: "^1.0.0", optional: false },
    ],
    delegation: {
        sources: ["forms.submit-v2", "forms.submit-authenticated-v2"],
        allow: [
            { contractId: "ulvia/cms.events", capabilityId: "initiators.capture", effect: "command", sensitive: true },
        ],
    },
});
