import { AssetReadRefusal } from "./asset.mjs";
/** Decode only in an empty, network-disabled Chromium context inside the Browser VM. */
export async function normalizeRaster(browser, bytes, contentType, maximumWidth, signal) {
    signal.throwIfAborted();
    const context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: false });
    const abort = () => {
        void context.close().catch(() => {});
    };
    signal.addEventListener("abort", abort, { once: true });
    try {
        signal.throwIfAborted();
        await context.route("**/*", (route) => route.abort());
        const page = await context.newPage();
        const value = await page.evaluate(
            async ({ base64, type, maximumWidth }) => {
                const raw = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
                let image;
                try {
                    image = await createImageBitmap(new Blob([raw], { type }));
                } catch {
                    return { refused: "DECODE" };
                }
                try {
                    if (image.width * image.height > 33554432) {
                        return { refused: "PIXELS" };
                    }
                    const scale = Math.min(1, maximumWidth / image.width, 4096 / image.height);
                    const canvas = document.createElement("canvas");
                    canvas.width = Math.max(1, Math.round(image.width * scale));
                    canvas.height = Math.max(1, Math.round(image.height * scale));
                    const ctx = canvas.getContext("2d", { alpha: false });
                    ctx.fillStyle = "#fff";
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
                    return { base64: canvas.toDataURL("image/jpeg", 0.88).split(",")[1] };
                } finally {
                    image.close();
                }
            },
            { base64: Buffer.from(bytes).toString("base64"), type: contentType, maximumWidth },
        );
        signal.throwIfAborted();
        if (value.refused) {
            throw new AssetReadRefusal(value.refused, "Asset decoding or pixel bound refused");
        }
        return { bytes: Buffer.from(value.base64, "base64"), contentType: "image/jpeg" };
    } finally {
        signal.removeEventListener("abort", abort);
        await context.close();
    }
}
