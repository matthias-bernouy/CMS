import { expect, test } from "bun:test";
import { chromium } from "playwright";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareCollectionRelease } from "@bernouy/repository/collections/build";
import { writeCurrentExampleSource } from "../fixture";
import { exportCollectionDocuments } from "../../../src/preview/export";
import { exampleExplorer } from "../../../src/preview/explorer";
import { serveExampleFiles } from "../../../src/preview/server";

test.skipIf(process.env.ULVIA_RUN_EXAMPLE_BROWSER !== "1")(
    "presentation and usage frames share viewport controls, validated settings and reset",
    async () => {
        const root = await mkdtemp(join(tmpdir(), "ulvia-interactive-documents-"));
        try {
            const source = await writeCurrentExampleSource(root);
            const exported = await exportCollectionDocuments(await prepareCollectionRelease(source), [], undefined, {
                locale: "fr",
            });
            const files = new Map([...exported.files, ...exampleExplorer(exported.frames)]);
            const server = serveExampleFiles(files, exported.dynamic);
            const browser = await chromium.launch({ headless: true });
            try {
                const page = await browser.newPage();
                const errors: string[] = [];
                page.on("pageerror", (error) => errors.push(error.message));
                await page.goto(server.url.href);
                const frame = page.frameLocator("#frame");
                const button = frame.locator("#contact-demo");
                await button.waitFor();
                expect(await button.innerText()).toBe("Présentation");
                expect(await button.getAttribute("size")).toBe("comfortable");
                await frame.locator("[data-ulvia-example-controls] select").selectOption("compact");
                await page.waitForFunction(() => document.querySelector("#frame") !== null);
                await frame.locator('#contact-demo[size="compact"]').waitFor();
                await frame.getByRole("button", { name: "Reset example" }).click();
                await frame.locator('#contact-demo[size="comfortable"]').waitFor();
                await button.click();
                expect(await button.getAttribute("aria-pressed")).toBe("true");
                await page.selectOption("#viewport", "390");
                await button.waitFor();
                expect(await frame.locator("html").evaluate(() => innerWidth)).toBe(390);
                await page.selectOption("#example", "2");
                await button.waitFor();
                expect(await frame.locator("[data-ulvia-example-controls]").count()).toBe(0);
                expect(await button.getAttribute("aria-pressed")).toBeNull();
                expect(errors).toEqual([]);
                await page.close();
            } finally {
                await browser.close();
                server.stop(true);
            }
        } finally {
            await rm(root, { recursive: true, force: true });
        }
    },
    30_000,
);
