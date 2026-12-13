import { CmsDocumentation } from "@bernouy/documentation";
import type { DocumentationEmbeddings } from "@bernouy/documentation";
import { MongoDocumentationVectors } from "@bernouy/documentation/mongo";
import type { Db } from "mongodb";
import { nativeDocumentationSource } from "./source";

export function createInstanceDocumentation(
    db: Db,
    value: Parameters<typeof nativeDocumentationSource>[0],
    model: DocumentationEmbeddings,
    requestPreparation?: () => void,
) {
    return new CmsDocumentation(
        nativeDocumentationSource(value),
        model,
        new MongoDocumentationVectors(db),
        undefined,
        requestPreparation,
    );
}
