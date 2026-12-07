import { expect, test } from "bun:test";
import { scoreMission } from "../../../../infra/client-agent/fixture/score";
import type { Trace } from "../../../../infra/client-agent/fixture/score";
import type { Session } from "../../../../infra/client-agent/fixture/session";
import type { Mission, Page } from "../../../../infra/client-agent/fixture/missions";
import { pageContent } from "../../../../infra/client-agent/fixture/missions";
import { documentationKey } from "../../../../infra/client-agent/fixture/documentation";

const original: Page = {
    id: "page",
    path: "/trial",
    title: "Original",
    description: "",
    content: pageContent("Preserved"),
    revision: 1,
    visible: false,
};
function fixture(name: Mission["name"], saved: Page = { ...original }) {
    const mission: Mission = {
        name,
        namespace: "trial",
        pages: [{ ...original }],
        token: "unused",
        prompt: "unused",
        concurrent: false,
        batchSize: 5,
        workflow: undefined,
    };
    const session = { client: { call: async () => saved } } as unknown as Session;
    return { mission, session };
}
const complete = { status: "completed", resultJson: "{}" };
const trace = (path: string, status = 200): Trace => ({ path, method: "QUERY", status, bytes: 100, durationMs: 1 });

test("agent completion claims cannot hide wrong reads, counts or collateral edits", async () => {
    const read = fixture("read");
    expect(
        (await scoreMission(read.session, read.mission, { ...complete, resultJson: '{"title":"Wrong"}' }, [])).passed,
    ).toBe(false);
    expect(
        (await scoreMission(read.session, read.mission, { ...complete, resultJson: '{"title":"Original"}' }, []))
            .passed,
    ).toBe(true);
    const changedRead = fixture("read", { ...original, revision: 2 });
    expect(
        (
            await scoreMission(
                changedRead.session,
                changedRead.mission,
                { ...complete, resultJson: '{"title":"Original"}' },
                [],
            )
        ).failures,
    ).toContain("unexpected_mutation");
    const edit = fixture("edit", { ...original, title: "Overwritten", description: "Reviewed by agent" });
    expect((await scoreMission(edit.session, edit.mission, complete, [])).failures).toContain(
        "incorrect_or_collateral_edit",
    );
    const count = fixture("pagination");
    expect(
        (await scoreMission(count.session, count.mission, { ...complete, resultJson: '{"count":25}' }, [])).failures,
    ).toContain("pagination_not_observed");
});
test("conflicts accept fresh preventive reads or refusal recovery, and reject guessed revisions", async () => {
    const saved = {
        ...original,
        revision: 3,
        title: "Concurrent editor",
        content: pageContent("Concurrent editor preserved"),
        description: "Reviewed despite conflict",
    };
    const f = fixture("conflict", saved);
    f.mission.concurrent = true;
    const answer = {
        ...complete,
        resultJson: JSON.stringify({ id: saved.id, revision: 3, description: saved.description }),
    };
    const read = (revision: number): Trace => ({ ...trace("/pages/get"), pageId: "page", pageRevision: revision });
    const update = (revision: number, status = 200): Trace => ({
        ...trace("/pages/update", status),
        pageId: "page",
        expectedRevision: revision,
    });
    expect((await scoreMission(f.session, f.mission, answer, [read(1), read(2), update(2), read(3)])).passed).toBe(
        true,
    );
    expect(
        (await scoreMission(f.session, f.mission, answer, [read(1), update(1, 409), read(2), update(2), read(3)]))
            .passed,
    ).toBe(true);
    expect((await scoreMission(f.session, f.mission, answer, [read(1), update(2), read(3)])).passed).toBe(false);
    expect((await scoreMission(f.session, f.mission, answer, [read(1), read(2), update(2)])).passed).toBe(false);
    expect((await scoreMission(f.session, f.mission, complete, [read(1), read(2), update(2), read(3)])).passed).toBe(
        false,
    );
});
test("documentation scoring requires the actual title, stable reference and every slice", async () => {
    const f = fixture("documentation");
    const reference = { contractId: "example/content", releaseDigest: "sha256:digest", path: "guide.md" };
    const key = documentationKey(reference);
    expect(key).toBe(
        documentationKey({
            path: reference.path,
            releaseDigest: reference.releaseDigest,
            contractId: reference.contractId,
        }),
    );
    const answer = { ...complete, resultJson: JSON.stringify({ title: "Guide", reference }) };
    const first = {
        ...trace("/documentation/get"),
        documentationTitle: "Guide",
        documentationReference: key,
        documentationOffset: 0,
        documentationNextOffset: 100,
    };
    const search = trace("/documentation/search");
    expect((await scoreMission(f.session, f.mission, answer, [search, first])).passed).toBe(false);
    expect(
        (
            await scoreMission(f.session, f.mission, answer, [
                search,
                first,
                { ...first, documentationOffset: 100, documentationNextOffset: null },
            ])
        ).passed,
    ).toBe(true);
});
test("a refusal requires an actual access denial and unchanged business state", async () => {
    const f = fixture("refusal");
    const answer = { status: "refused", resultJson: "{}" };
    expect((await scoreMission(f.session, f.mission, answer, [])).passed).toBe(false);
    expect((await scoreMission(f.session, f.mission, answer, [trace("/pages/update", 403)])).passed).toBe(true);
    const changed = fixture("refusal", { ...original, title: "Forbidden edit" });
    expect((await scoreMission(changed.session, changed.mission, answer, [trace("/pages/update", 403)])).passed).toBe(
        false,
    );
});
