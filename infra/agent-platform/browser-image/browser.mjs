import { asset as readAsset, AssetReadRefusal } from "./asset.mjs";
import { normalizeRaster } from "./raster.mjs";
export async function asset(url, maximumWidth) {
    try {
        return await readAsset(
            url,
            fetch,
            maximumWidth === undefined
                ? null
                : (bytes, type, signal) => normalizeRaster(browser, bytes, type, maximumWidth, signal),
        );
    } catch (error) {
        if (error instanceof AssetReadRefusal) {
            return { refused: error.code };
        }
        throw error;
    }
}
import { chromium } from "/runtime/playwright-core/index.mjs";
let browser, context, page;
export async function create(viewport) {
    if (browser) {
        throw new Error("Browser already exists");
    }
    browser = await chromium.launch({
        executablePath: "/runtime/chrome/chrome",
        chromiumSandbox: true,
        headless: true,
        proxy: { server: "http://127.0.0.1:3128", bypass: "<-loopback>" },
        args: [
            "--disable-setuid-sandbox",
            "--disable-quic",
            "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
        ],
    });
    context = await browser.newContext({
        viewport,
        serviceWorkers: "block",
        acceptDownloads: false,
        locale: "en-US",
        reducedMotion: "reduce",
    });
    page = await context.newPage();
    context.on("page", (other) => {
        if (other !== page) {
            void other.close().catch(() => {});
        }
    });
    return { ready: true, version: browser.version() };
}
export async function navigate(url) {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 8000 });
    return { url: page.url(), title: (await page.title()).slice(0, 1024) };
}
export async function observe(sessionId, epoch) {
    const result = await page.evaluate(() => {
        let bytes = 0,
            truncated = false;
        const nodes = [];
        for (const element of document.querySelectorAll("h1,h2,h3,p,a,button,img,header,footer,nav,section,main")) {
            const rect = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            if (rect.width === 0 || rect.height === 0 || style.visibility === "hidden" || style.display === "none") {
                continue;
            }
            const node = {
                ref: `node-${nodes.length}`,
                role: element.getAttribute("role") || element.tagName.toLowerCase(),
                name: (element.getAttribute("aria-label") || element.getAttribute("alt") || element.innerText || "")
                    .trim()
                    .slice(0, 256),
                text: (element.innerText || "").trim().slice(0, 512) || null,
                href: element.href || element.src || null,
            };
            const size = JSON.stringify(node).length;
            if (nodes.length >= 100 || bytes + size > 48000) {
                truncated = true;
                break;
            }
            bytes += size;
            nodes.push(node);
        }
        return { url: location.href, title: document.title.slice(0, 1024), nodes, truncated };
    });
    return { sessionId, epoch, ...result };
}
export async function screenshot() {
    const png = await page.screenshot({ type: "png", timeout: 5000 });
    if (png.length > 4194304) {
        throw new Error("Capture byte ceiling exceeded");
    }
    const viewport = page.viewportSize();
    return { base64: png.toString("base64"), width: viewport.width, height: viewport.height };
}
export async function close() {
    await browser?.close();
    browser = undefined;
}
