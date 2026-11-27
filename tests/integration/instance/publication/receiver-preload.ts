import { createRequire } from "node:module";
import type { FilesystemRepositoryPublicationRegistry as Registry } from "@bernouy/repository/repository/filesystem";
import type { CollectionPublicationBuildError as BuildError } from "@bernouy/repository/repository/publication";

export const receiverPreload = import.meta.path;

/** Disposable receiver policy fault. All corrected builds use the ordinary compiler and persistence. */
if (Bun.main === "/app/packages/runtimes/ulvia-provider-server/src/index.ts") {
    const require = createRequire("/app/packages/runtimes/ulvia-provider-server/package.json");
    const { FilesystemRepositoryPublicationRegistry } = require("@bernouy/repository/repository/filesystem") as {
        FilesystemRepositoryPublicationRegistry: typeof Registry;
    };
    const { CollectionPublicationBuildError } = require("@bernouy/repository/repository/publication") as {
        CollectionPublicationBuildError: typeof BuildError;
    };
    const original = FilesystemRepositoryPublicationRegistry.prototype.buildCollection;
    FilesystemRepositoryPublicationRegistry.prototype.buildCollection = function (...args) {
        const [envelope] = args;
        if (JSON.parse(envelope.canonicalJson).collectionId === "diagnostics.test/sample" && envelope.sourceJson) {
            const source = JSON.parse(envelope.sourceJson) as { files: { path: string; content: string }[] };
            const style = source.files.find(
                (file) => file.path.endsWith("/style.css") && file.content.includes("display: grid"),
            );
            if (style) {
                throw new CollectionPublicationBuildError({
                    code: "compilation_failed",
                    issues: [
                        {
                            code: "collection.style.grid_unsupported",
                            path: style.path,
                            message:
                                "This test receiver does not support display: grid. Use display: block and prepare again.",
                        },
                    ],
                });
            }
        }
        return original.apply(this, args);
    };
}
