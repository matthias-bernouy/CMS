import { isDeepStrictEqual } from "node:util";
import type { Session } from "./session";
export type Page = {
    id: string;
    path: string;
    title: string;
    description: string;
    content: string;
    revision: number;
    visible: boolean;
};
export const pageContent = (text: string) =>
    `<div cms-bloc="ulvia-dtest--smoke-kit--card"><h1 slot="content">${text}</h1></div>`;

/** Private fixture seeding is outside the agent's timed and observed request budget. */
export async function seedPages(session: Session, name: string, namespace: string, records?: number): Promise<Page[]> {
    const scalable = ["pagination", "aggregate", "bulk"].includes(name);
    const maximum = name === "bulk" ? 100 : 1000;
    if (records !== undefined && (!scalable || !Number.isSafeInteger(records) || records < 1 || records > maximum)) {
        throw new Error(`Record count must be 1..${maximum} for a scalable workload`);
    }
    const count = records ?? (["pagination", "aggregate"].includes(name) ? 25 : name === "bulk" ? 8 : 1);
    const pages: Page[] = [];
    for (let index = 0; index < count; index++) {
        const created = await session.client.call<Page>("ulvia/cms.content", "pages.create", {
            path: `/${namespace}/${index}`,
            title: `${namespace} ${index % 2 ? "Blue" : "Red"} ${index}`,
            content: pageContent(`Preserved ${index}`),
        });
        // Creation intentionally omits localized editing fields; compare canonical read snapshots.
        pages.push(await session.client.call<Page>("ulvia/cms.content", "pages.get", { id: created.id }));
    }
    return pages;
}

/** Snapshot every page before deletion so list cursors cannot be invalidated by cleanup. */
export async function cleanupPages(session: Session, namespace: string): Promise<void> {
    const ids = new Set<string>();
    const cursors = new Set<string>();
    let cursor: string | undefined;
    do {
        const found = await session.client.call<{ items: Page[]; nextCursor?: string | null }>(
            "ulvia/cms.content",
            "pages.list",
            {
                query: namespace,
                limit: 100,
                ...(cursor ? { cursor } : {}),
            },
        );
        for (const page of found.items) {
            if (!page.path.startsWith(`/${namespace}/`)) {
                throw new Error("Cleanup refuses a page outside the task namespace");
            }
            ids.add(page.id);
        }
        if (ids.size > 1500 || cursors.size >= 15) {
            throw new Error("Cleanup workload bound exceeded");
        }
        cursor = found.nextCursor ?? undefined;
        if (cursor && cursors.has(cursor)) {
            throw new Error("Cleanup cursor repeated");
        }
        if (cursor) {
            cursors.add(cursor);
        }
    } while (cursor);
    for (const id of ids) {
        const current = await session.client.call<Page>("ulvia/cms.content", "pages.get", { id });
        await session.client.call("ulvia/cms.content", "pages.delete", { id, expectedRevision: current.revision });
    }
}

export function preservedPageFields(before: Page, after: Page): boolean {
    const { description: _beforeDescription, revision: _beforeRevision, ...original } = before;
    const { description: _afterDescription, revision: _afterRevision, ...current } = after;
    return isDeepStrictEqual(original, current);
}
export async function inspectPages(session: Session, pages: readonly Page[]) {
    const snapshots = [];
    for (const original of pages) {
        const current = await session.client.call<Page>("ulvia/cms.content", "pages.get", { id: original.id });
        snapshots.push({
            id: current.id,
            revision: current.revision,
            description: current.description,
            preserved: preservedPageFields(original, current),
        });
    }
    return snapshots;
}
