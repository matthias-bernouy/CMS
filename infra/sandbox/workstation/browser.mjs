import { chromium } from "playwright";
/** Convenience defaults only; networking is enforced outside this VM. */
export function launchBrowser(options = {}) {
    return chromium.launch({
        chromiumSandbox: true,
        headless: true,
        proxy: { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1,[::1]" },
        args: ["--disable-setuid-sandbox", "--disable-quic"],
        ...options,
    });
}
