import type { GatewayResult } from "@bernouy/cms-gateway/source";

export type CaptureFileRead = (
    capabilityId: string,
    input: Readonly<Record<string, unknown>>,
    signal?: AbortSignal,
) => Promise<GatewayResult>;

/** The browser never receives credentials. Signed/public URLs retain normal Files authorization. */
export async function readCaptureFile(invoke: CaptureFileRead, path: string, signal?: AbortSignal): Promise<Response> {
    const url = new URL(path, "https://capture.invalid");
    const match =
        /^\/\.cms\/call\/ulvia\/cms\.files\/files\/([^/]+)\/([^/]+)(?:\/representations\/([^/]+)\/(\d+)\.webp)?$/u.exec(
            url.pathname,
        );
    if (
        !match ||
        [...url.searchParams.keys()].some((name) => name !== "access") ||
        url.searchParams.getAll("access").length > 1
    ) {
        return new Response(null, { status: 404 });
    }
    const representation = match[3] !== undefined;
    const result = await invoke(
        representation ? "representations.read" : "files.read",
        {
            fileId: decodeURIComponent(match[1]!),
            generation: decodeURIComponent(match[2]!),
            ...(url.searchParams.has("access") ? { access: url.searchParams.get("access") } : {}),
            ...(representation ? { profile: decodeURIComponent(match[3]!), width: Number(match[4]) } : {}),
        },
        signal,
    );
    if (result.kind !== "binary") {
        return new Response(null, { status: 404 });
    }
    return new Response(result.stream, {
        headers: { "content-type": result.contentType, "cache-control": "private, no-store" },
    });
}
