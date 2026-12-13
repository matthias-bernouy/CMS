import type { EventInitiator } from "@bernouy/cms-gateway/events";
import type { Db } from "mongodb";
import { eventFingerprint } from "@bernouy/cms-gateway/events";
import { EventsError } from "@bernouy/cms-events";

/** One owner-scoped lookup; bounded projected metadata never transfers the business payload. */
export async function originParent(
    db: Db,
    siteId: string,
    installationId: string,
    deliveryId: string,
    consumerContractId?: string,
) {
    if (
        [siteId, installationId, deliveryId, ...(consumerContractId === undefined ? [] : [consumerContractId])].some(
            (value) => typeof value !== "string" || value.length < 1 || value.length > 256,
        )
    ) {
        throw new EventsError("FORBIDDEN");
    }
    const match = {
        id: deliveryId,
        "subscription.owner.siteId": siteId,
        "subscription.owner.installationId": installationId,
        ...(consumerContractId ? { "subscription.owner.consumerContractId": consumerContractId } : {}),
    };
    const conditions = [
        { $eq: ["$$delivery.id", { $literal: deliveryId }] },
        { $eq: ["$$delivery.subscription.owner.siteId", { $literal: siteId }] },
        { $eq: ["$$delivery.subscription.owner.installationId", { $literal: installationId }] },
        ...(consumerContractId
            ? [{ $eq: ["$$delivery.subscription.owner.consumerContractId", { $literal: consumerContractId }] }]
            : []),
    ];
    const delivery = {
        $arrayElemAt: [
            {
                $map: {
                    input: {
                        $filter: { input: "$record.deliveries", as: "delivery", cond: { $and: conditions }, limit: 1 },
                    },
                    as: "delivery",
                    in: {
                        id: "$$delivery.id",
                        subscription: { id: "$$delivery.subscription.id", owner: "$$delivery.subscription.owner" },
                    },
                },
            },
            0,
        ],
    };
    const metadata = { delivery, causation: "$record.event.causation", initiator: "$record.event.initiator" };
    const valid = { $lte: [{ $bsonSize: metadata }, 8192] };
    const row = await db
        .collection("domain_event_outbox")
        .findOne(
            { siteId, "record.deliveries": { $elemMatch: match } },
            { projection: { _id: 0, valid, metadata: { $cond: [valid, metadata, null] } }, maxTimeMS: 2000 },
        );
    if (
        !row ||
        row.valid !== true ||
        !row.metadata?.delivery ||
        row.metadata.delivery.subscription.owner.siteId !== siteId ||
        row.metadata.delivery.subscription.owner.installationId !== installationId ||
        (consumerContractId && row.metadata.delivery.subscription.owner.consumerContractId !== consumerContractId)
    ) {
        throw new EventsError("FORBIDDEN");
    }
    const parent = row.metadata;
    if (
        Object.keys(parent.delivery.subscription.owner).sort().join(",") !==
            "consumerContractId,installationId,siteId" ||
        typeof parent.delivery.subscription.id !== "string" ||
        parent.delivery.subscription.id.length < 1 ||
        parent.delivery.subscription.id.length > 128
    ) {
        throw new EventsError("FORBIDDEN");
    }
    const prior: string[] = parent.causation === undefined ? [] : parent.causation;
    if (
        !Array.isArray(prior) ||
        prior.length >= 32 ||
        prior.some((hash) => typeof hash !== "string" || !/^[a-f0-9]{64}$/u.test(hash))
    ) {
        throw new EventsError("INVALID_INPUT");
    }
    return {
        causation: [
            ...prior,
            eventFingerprint({ owner: parent.delivery.subscription.owner, id: parent.delivery.subscription.id }),
        ],
        initiator: parent.initiator as EventInitiator | undefined,
    };
}
