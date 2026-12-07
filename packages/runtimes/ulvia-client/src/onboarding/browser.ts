import { spawn } from "node:child_process";
import { platform } from "node:os";

export async function openConnectionBrowser(url: string): Promise<boolean> {
    const os = platform();
    const command = os === "darwin" ? "open" : os === "win32" ? "rundll32" : "xdg-open";
    const args = os === "win32" ? ["url.dll,FileProtocolHandler", url] : [url];
    return new Promise((resolve) => {
        const child = spawn(command, args, { stdio: "ignore", shell: false });
        const timer = setTimeout(() => {
            child.kill();
            resolve(false);
        }, 5000);
        child.once("error", () => {
            clearTimeout(timer);
            resolve(false);
        });
        child.once("exit", (code) => {
            clearTimeout(timer);
            resolve(code === 0);
        });
    });
}
