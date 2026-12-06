import type { Collection } from "mongodb";
import type {
    ProviderPublicationActor,
    ProviderPublicationOperationPage,
    ProviderPublicationOperationSummary,
} from "@bernouy/ulvia-provider";

export type PublicationOperationDocument = {
    _id: string;
    input: { preparationId: string; expectedDigest: string };
    status: ProviderPublicationOperationSummary["status"];
    createdAt: string;
    updatedAt: string;
    errorCode?: string;
};

/** Scope before limit; load only the references needed for the author's exact detail read. */
export async function listPublications(
    records: Collection<PublicationOperationDocument>,
    siteId: string,
    actor: ProviderPublicationActor,
    cursor: string | undefined,
    limit: number,
): Promise<ProviderPublicationOperationPage> {
    const documents = await records
        .find(
            {
                siteId,
                contractId: "ulvia/cms.authoring",
                capabilityId: "publish-collection-operation",
                "context.providerId": actor.providerId,
                "context.subjectId": actor.subjectId,
                ...(cursor ? { _id: { $lt: cursor } } : {}),
            },
            {
                projection: {
                    _id: 1,
                    "input.preparationId": 1,
                    "input.expectedDigest": 1,
                    status: 1,
                    createdAt: 1,
                    updatedAt: 1,
                    errorCode: 1,
                },
            },
        )
        .sort({ _id: -1 })
        .limit(limit + 1)
        .toArray();
    const items = documents.slice(0, limit).map((record) => ({
        operationId: record._id,
        preparationId: record.input.preparationId,
        expectedDigest: record.input.expectedDigest,
        status: record.status,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        ...(record.errorCode ? { errorCode: record.errorCode } : {}),
    }));
    return { items, ...(documents.length > limit ? { nextCursor: items.at(-1)!.operationId } : {}) };
}
