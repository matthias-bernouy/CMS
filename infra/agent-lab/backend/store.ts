import { mkdir, open, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { recoverTaskCheckpoint } from "@bernouy/agent-runtime";
import type { State, Conversation } from "./types";

/** Single-process development adapter. Any uncertain write fences further work. */
export class Store {
    private current: State = { conversations: [] };
    private tail = Promise.resolve();
    private failed = false;
    constructor(private readonly root: string) {}
    get state(): State {
        if (this.failed) {
            throw new Error("Conversation store requires restart and recovery after an uncertain write");
        }
        return this.current;
    }
    async load() {
        await mkdir(this.root, { recursive: true, mode: 0o700 });
        const file = Bun.file(join(this.root, "conversations.json"));
        if (await file.exists()) {
            if (file.size > 8 * 1024 * 1024) {
                throw new Error("Conversation storage limit exceeded");
            }
            const parsed = await file.json();
            if (!parsed || !Array.isArray(parsed.conversations) || Object.keys(parsed).length !== 1) {
                throw new Error("Invalid conversation storage");
            }
            this.current = parsed;
        }
        await this.update(() => {
            for (const conversation of this.state.conversations) {
                for (const run of conversation.runs) {
                    if (run.state === "running") {
                        if (run.checkpoint) {
                            run.checkpoint = recoverTaskCheckpoint(run.checkpoint);
                        }
                        run.state =
                            run.pendingMutation || run.checkpoint?.status === "uncertain" ? "uncertain" : "failed";
                        run.error =
                            "Host restarted. Inspect affected resources before continuing; no tool call was replayed.";
                    }
                }
            }
        });
    }
    owned(id: string, owner: string): Conversation {
        const conversation = this.state.conversations.find((value) => value.id === id && value.owner === owner);
        if (!conversation) {
            throw new Error("Conversation not found");
        }
        return conversation;
    }
    update(mutate: () => void): Promise<void> {
        const next = this.tail.then(async () => {
            const before = JSON.stringify(this.state);
            let temporary: string | undefined;
            let writeStarted = false;
            try {
                mutate();
                const body = JSON.stringify(this.state);
                if (Buffer.byteLength(body) > 8 * 1024 * 1024) {
                    throw new Error("Conversation storage limit exceeded");
                }
                temporary = join(this.root, `state-${crypto.randomUUID()}.tmp`);
                writeStarted = true;
                const file = await open(temporary, "wx", 0o600);
                try {
                    await file.writeFile(body);
                    await file.sync();
                } finally {
                    await file.close();
                }
                await rename(temporary, join(this.root, "conversations.json"));
                const directory = await open(this.root, "r");
                try {
                    await directory.sync();
                } finally {
                    await directory.close();
                }
            } catch (error) {
                // References retained by a running task cannot be safely rolled back.
                // Refusals that changed nothing remain ordinary application errors.
                try {
                    this.failed ||= writeStarted || JSON.stringify(this.current) !== before;
                } catch {
                    this.failed = true;
                }
                throw error;
            } finally {
                if (temporary) {
                    await rm(temporary, { force: true }).catch(() => {
                        this.failed = true;
                    });
                }
            }
        });
        this.tail = next.catch(() => {});
        return next;
    }
}
