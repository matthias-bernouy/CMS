import { expect } from "bun:test";
import { newTaskCheckpoint } from "../src/exports/index";
import type { TaskDecision, TaskLimits, TaskPorts } from "../src/exports/index";
export const limits: TaskLimits = {
    maxSteps: 8,
    maxTokens: 1000,
    maxContextChars: 65536,
    maxCodeChars: 1000,
    maxOutputChars: 4096,
    maxResponseChars: 4096,
};
export const completed: TaskDecision = { kind: "finish", outcome: "completed", text: "Done with verified evidence" };
export function fixture(decisions: TaskDecision[] = [completed]) {
    let persisted = newTaskCheckpoint();
    let executions = 0;
    let reviewed = 0;
    let rejectFirst = false;
    let denied = false;
    const progress: string[] = [];
    const ports: TaskPorts = {
        async authorize() {
            if (denied) {
                throw new Error("revoked");
            }
        },
        async decide() {
            return { decision: decisions.shift() ?? completed, usage: { input: 10, output: 1 } };
        },
        async review() {
            reviewed++;
            return {
                accepted: !(rejectFirst && reviewed === 1),
                reason: "The proposed answer only announces work; execute the task",
                usage: { input: 10, output: 1 },
            };
        },
        async execute(id) {
            executions++;
            expect(persisted.pending).toEqual({ kind: "execution", id });
            return { output: "verified tool result", uncertain: false };
        },
        async save(state, expected) {
            expect(expected).toBe(persisted.revision);
            persisted = structuredClone(state);
        },
        async progress(text) {
            progress.push(text);
        },
    };
    return {
        ports,
        persisted: () => persisted,
        executions: () => executions,
        progress,
        rejectFirst() {
            rejectFirst = true;
        },
        revoke() {
            denied = true;
        },
    };
}
