import {
    agentsImplementation,
    retainedAgentsImplementation,
    agentOperatorImplementation,
} from "./implementations/execution/agents";
import { llmImplementation } from "./implementations/execution/llm";
import { sandboxImplementation } from "./implementations/execution/sandbox";
import { eventsImplementation } from "./implementations/automation/events";
import { workflowsImplementation } from "./implementations/automation/workflows";
import { emailTemplatesImplementation } from "./implementations/communication/templates";
import { routingImplementation } from "./implementations/provider/routing";
import { clusterLogsImplementation } from "./implementations/provider/clusterLogs";
import { hostingTlsImplementation } from "./implementations/provider/tls";
import { monitoringImplementation } from "./implementations/provider/monitoring";
import { hostingImplementation } from "./implementations/provider/hosting";
import { installationsImplementation } from "./implementations/repository/installations";
import { repositoryImplementation } from "./implementations/repository/registry";
import { authoringImplementation } from "./implementations/repository/authoring";
import { contentImplementation } from "./implementations/content/content";
import { accessImplementation } from "./implementations/security/access";
import { observabilityImplementation } from "./implementations/observability";
import { filesImplementation } from "./implementations/content/files";
import { secretsImplementation } from "./implementations/security/secrets";
import { smtpEmailerImplementation, formsImplementation } from "./implementations/communication/emailer";

import { providerConnectionsImplementation } from "./implementations/provider/connections";
import { providerCmsInstancesFeature } from "./provider/instances/feature";
import type { ContractImplementation, FeatureDefinition } from "@bernouy/ulvia-sdk";
import type { UlviaProviderFeatureServices } from "../../ports/index";

type OfficialFeatureSource =
    | { readonly implementation: ContractImplementation<UlviaProviderFeatureServices> }
    | { readonly definition: FeatureDefinition };

/** One inventory distinguishes executable implementations from published protocol templates. */
const officialFeatureInventory: readonly OfficialFeatureSource[] = Object.freeze([
    { implementation: sandboxImplementation },
    { implementation: llmImplementation },
    { implementation: agentsImplementation },
    { implementation: agentOperatorImplementation },
    { implementation: retainedAgentsImplementation },
    { implementation: smtpEmailerImplementation },
    { implementation: emailTemplatesImplementation },
    { implementation: formsImplementation },
    { implementation: eventsImplementation },
    { implementation: workflowsImplementation },
    { implementation: accessImplementation },
    { implementation: contentImplementation },
    { implementation: authoringImplementation },
    { implementation: secretsImplementation },
    { implementation: filesImplementation },
    { implementation: observabilityImplementation },
    { implementation: providerConnectionsImplementation },
    { implementation: repositoryImplementation },
    { implementation: installationsImplementation },
    { implementation: hostingImplementation },
    { implementation: monitoringImplementation },
    { implementation: routingImplementation },
    { implementation: clusterLogsImplementation },
    { implementation: hostingTlsImplementation },
    { definition: providerCmsInstancesFeature },
]);
export const officialFeatureImplementations = officialFeatureInventory.flatMap((source) =>
    "implementation" in source ? [source.implementation] : [],
);
export const officialFeatureTemplates = officialFeatureInventory.flatMap((source) =>
    "definition" in source ? [source.definition] : [],
);
