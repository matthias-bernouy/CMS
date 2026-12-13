type SavedFile = { path: string; content: string };
export function validateFiles(value: unknown): SavedFile[] {
    if (!Array.isArray(value) || value.length > 64) {
        throw new Error("Invalid workspace checkpoint");
    }
    let total = 0;
    const names = new Set<string>();
    for (const file of value) {
        if (
            !file ||
            typeof file.path !== "string" ||
            file.path.length > 512 ||
            !/^[a-zA-Z0-9._/-]+$/.test(file.path) ||
            file.path.startsWith("/") ||
            file.path.split("/").some((part: string) => !part || part === "." || part === "..") ||
            file.path.split("/").length > 8 ||
            names.has(file.path) ||
            typeof file.content !== "string" ||
            !/^[a-zA-Z0-9+/]*={0,2}$/.test(file.content)
        ) {
            throw new Error("Unsafe checkpoint file refused");
        }
        names.add(file.path);
        const size = Buffer.from(file.content, "base64").byteLength;
        total += size;
        if (size > 1024 * 1024 || total > 4 * 1024 * 1024) {
            throw new Error("Persistent workspace quota exceeded");
        }
    }
    return value;
}
