import type { HttpBindingDefinition } from "./HttpBinding";

/** Closed historical v1 metadata; no runtime adapter or authoring API exposes this protocol. */
interface ArchivedBindingDefinition {
    readonly transport: "mcp";
    readonly tool?: Readonly<{ name?: string; title?: string; description?: string }>;
}

/** Stable IDs distinguish alternate exposures of the same domain operation. */
export type CapabilityBinding = (HttpBindingDefinition | ArchivedBindingDefinition) & {
    readonly id: string;
    readonly deprecation?: Readonly<{ retirement: true; reason: string }>;
};
