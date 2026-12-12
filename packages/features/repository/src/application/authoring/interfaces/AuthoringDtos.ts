import type { z } from "zod";
import type { preparationInventoryInputSchema, preparationInventorySchema } from "../schemas/preparations/inventory";
export type PreparationInventoryQuery = z.input<typeof preparationInventoryInputSchema>;
export type PreparationInventoryPage = z.output<typeof preparationInventorySchema>;
import type { connectionStatusSchema } from "repository/application/authoring/schemas/connection";
import type {
    namespaceInventoryInputSchema,
    namespaceInventorySchema,
} from "repository/application/authoring/schemas/namespaces";
import type {
    publishWorkflowOutputSchema,
    publishSourceOutputSchema,
    publishCollectionOutputSchema,
} from "repository/application/authoring/schemas/publication";
export type RepositoryConnectionStatus = z.output<typeof connectionStatusSchema>;
export type NamespaceInventoryQuery = z.input<typeof namespaceInventoryInputSchema>;
export type NamespaceInventoryPage = z.output<typeof namespaceInventorySchema>;
export type NamespaceAccess = NamespaceInventoryPage["items"][number];
export type SourcePublication = z.output<typeof publishSourceOutputSchema>;
export type CollectionPublication = z.output<typeof publishCollectionOutputSchema>;
export type WorkflowPublication = z.output<typeof publishWorkflowOutputSchema>;

export type ArtifactPublication = SourcePublication | WorkflowPublication;
