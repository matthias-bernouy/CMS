import { expect, test } from "bun:test";
import { officialContract } from "../../../execution/messages/fixtures";
import { captureFixture } from "./fixture";

test.skipIf(process.env.ULVIA_RUN_CAPTURE_BROWSER !== "1")(
    "HTTP journey chooses an example, creates a draft, sees overflow, corrects and recaptures both viewports",
    async () => {
        const { call: provider, ports, close } = await captureFixture();
        try {
            const admission = await officialContract("ulvia/cms.content");
            let subjectId = "admin";
            const invoke = async (capability: string, input: Record<string, unknown>) => {
                expect(admission.release.capabilities.some(({ id }) => id === capability)).toBe(true);
                return (await provider(capability, input, { claims: { actorKind: "administrator", subjectId } }))!;
            };
            const output = async (capability: string, input: Record<string, unknown>): Promise<any> => {
                const response = await invoke(capability, input);
                expect([200, 201]).toContain(response.status);
                return response.json();
            };
            const image = async (captureId: string) => {
                const response = await invoke("captures.image", { captureId });
                expect(response.status).toBe(200);
                expect(response.headers.get("content-type")).toStartWith("image/png");
                const bytes = new Uint8Array(await response.arrayBuffer());
                expect(bytes.byteLength).toBeGreaterThan(8);
                expect([...bytes.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
            };
            const examples = await output("examples.list", { collectionId: "proof/ui", locale: "en" });
            expect(examples.items[0].previews).toHaveLength(2);
            const example = await output("examples.get", { collectionId: "proof/ui", exampleId: examples.items[0].id });
            const demonstration = await output("examples.capture", {
                collectionId: "proof/ui",
                exampleId: "sample",
                previewId: "mobile",
                locale: "en",
                themeMode: "light",
            });
            await image(demonstration.captureId);
            const page = await output("pages.create", {
                path: "/proof",
                title: "Proof",
                content: example.document.html,
            });
            const capture = (revision: number, width: number) =>
                output("pages.capture", {
                    id: page.id,
                    expectedRevision: revision,
                    locale: "en",
                    options: { width, height: 600, mode: "viewport", themeMode: "light" },
                });
            const before = await capture(page.revision, 390);
            expect(before.diagnostics).toContain("Horizontal overflow detected");
            await image(before.captureId);
            subjectId = "other-admin";
            const foreign = await invoke("captures.image", { captureId: before.captureId });
            expect(foreign.status).toBeGreaterThanOrEqual(400);
            expect(foreign.status).toBeLessThan(500);
            await foreign.body?.cancel();
            subjectId = "admin";
            const anonymous = (await provider(
                "pages.capture",
                {
                    id: page.id,
                    expectedRevision: page.revision,
                    locale: "en",
                    options: { width: 390, height: 600, mode: "viewport", themeMode: "light" },
                },
                { claims: { actorKind: "anonymous" } },
            ))!;
            expect(anonymous.status).toBe(403);
            await anonymous.body?.cancel();
            const updated = await output("pages.update", {
                id: page.id,
                expectedRevision: page.revision,
                content: '<div cms-bloc="proof--ui--panel"><p>Fits the viewport.</p></div>',
            });
            const stale = await invoke("pages.capture", {
                id: page.id,
                expectedRevision: page.revision,
                locale: "en",
                options: { width: 390, height: 600, mode: "viewport", themeMode: "light" },
            });
            expect(stale.status).toBe(409);
            await stale.body?.cancel();
            for (const width of [390, 960]) {
                const after = await capture(updated.revision, width);
                expect(after.diagnostics).not.toContain("Horizontal overflow detected");
                expect(after.source.revision).toStartWith(String(updated.revision) + ":");
                expect(after.digest).not.toBe(before.digest);
                await image(after.captureId);
            }
            expect((await ports.repo.getPageById(page.id))!.visible).toBeFalse();
        } finally {
            await close();
        }
    },
    45_000,
);
