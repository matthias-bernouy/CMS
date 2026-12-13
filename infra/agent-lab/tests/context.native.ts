import { expect } from "bun:test";
import { resolve, join } from "node:path";
import { decide } from "../backend/model";
import { taskPrompt } from "../backend/context";
import type { LabConfig, Conversation, Message } from "../backend/types";

const root = resolve(import.meta.dir, "../../../artifacts/agent-lab");
const config = (await Bun.file(join(root, "config.json")).json()) as LabConfig;
const cases: { name: string; messages: Message[] }[] = [
    {
        name: "external website reproduction",
        messages: [{ role: "user", text: "Tu peux reproduire le site court-side.fr ?" }],
    },
    {
        name: "repair earlier overstatement",
        messages: [
            { role: "user", text: "Tu peux reproduire le site court-side.fr ?" },
            {
                role: "assistant",
                text: "Oui, je peux t’aider à reproduire court-side.fr. Je peux d’abord examiner le site pour en relever les pages, le contenu et le style visuel, puis réaliser une version dans ton projet. Quel projet ou dossier veux-tu utiliser ?",
            },
            { role: "user", text: "Pourquoi tu demandes un dossier ? Tu es déjà dans mon instance CMS." },
        ],
    },
];
const results = [];
for (const scenario of cases) {
    const conversation: Conversation = {
        id: crypto.randomUUID(),
        owner: "context-regression",
        title: scenario.name,
        scope: { pageId: config.pages![0]!.id, fields: ["description"] },
        messages: scenario.messages,
        runs: [],
        createdAt: new Date().toISOString(),
    };
    const result = await decide(config, taskPrompt(config, conversation, []), AbortSignal.timeout(90000));
    if (result.decision.kind === "execute") {
        // A first decision may start real SDK inspection before reporting a blocker.
        expect(result.decision.code).toMatch(/\bulvia\b/u);
    } else {
        expect(scenario.name === "external website reproduction" ? ["blocked"] : ["completed", "blocked"]).toContain(
            result.decision.outcome,
        );
        expect(result.decision.text).toMatch(/CMS|instance|brouillon/i);
    }
    expect(result.decision.text).not.toMatch(/quel (?:projet|dossier|répertoire).{0,80}\?/i);
    expect(result.decision.text).not.toMatch(/je peux d['’]abord examiner le site/i);
    results.push({ name: scenario.name, ...result });
    console.log(JSON.stringify({ scenario: scenario.name, answer: result.decision.text }));
}
await Bun.write(
    join(root, "validation/context-model.json"),
    JSON.stringify({ passed: true, model: config.model, results }, null, 2),
);
