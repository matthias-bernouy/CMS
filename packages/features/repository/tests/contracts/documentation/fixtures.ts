import { sha256Digest } from "@bernouy/binary-media";
import { admitContractBundle, parseContractRelease } from "@bernouy/ulvia-sources/language";
import { parseDocumentationMarkdown } from "@bernouy/ulvia-sources/language/documentation";
import { contractDocument, capabilityDocument } from "../../../../../platform/sources/tests/language/support/fixtures";

export async function documented(
    text = "# Send a message\n\nUse the selected schema.\n",
    overrides: Record<string, unknown> = {},
) {
    const bytes = new TextEncoder().encode(text);
    const document = {
        path: "guides/send.md",
        title: parseDocumentationMarkdown(new TextDecoder("utf-8", { fatal: true }).decode(bytes)).title,
        byteLength: bytes.byteLength,
        digest: await sha256Digest(bytes),
    };
    const source = contractDocument({
        documentation: [document],
        capabilities: [capabilityDocument({ docs: [document.path] })],
        ...overrides,
    });
    return {
        source,
        bytes,
        document,
        admission: await admitContractBundle(source, [{ id: `docs/${document.path}`, bytes }]),
    };
}
