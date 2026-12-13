import { capabilitiesFor, z } from "@bernouy/ulvia-sdk";
import { errors, binding } from "./bindings";
import { id, revision } from "../schemas/public";
import type { AgentServices } from "../interfaces/Agents";
const define = capabilitiesFor<AgentServices>();
export const acknowledge = define({
    id: "runs.acknowledge",
    access: "admin",
    description:
        "After independently inspecting affected resources, explicitly acknowledge an uncertain run so a new task may start. Retain its uncertain history and all unresolved quota reservations. Never repeat an action or clear unknown model usage.",
    behavior: { effect: "command", execution: "sync", idempotency: "keyed", sensitive: true },
    input: z.strictObject({
        conversationId: id,
        runId: id,
        expectedRevision: revision,
        acknowledgeUncertainEffects: z.boolean(),
    }),
    output: z.strictObject({ acknowledged: z.boolean(), conversationRevision: revision }),
    errors,
    bindings: binding("runs.acknowledge", true),
    docs: ["recovery.md"],
    authorize: ({ context, services }) => services.agents.authorize(context),
    execute: ({ context, input, services }) => services.agents.acknowledge(context, input),
});
