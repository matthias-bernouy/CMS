import type { SourceInvocationActor } from "cms-gateway/protocol/source/interfaces";
import { parseSourceInvocationActor } from "cms-gateway/protocol/source/claims";
import type { SourceAuthorizedInvocation, SourceGatewayOptions } from "../interfaces/ports";
import { SourceGatewayError } from "../../errors";

/** Global CMS subjects never cross the Source wire, including public capabilities. */
export async function sourceWireActor(
    context: SourceAuthorizedInvocation,
    options: SourceGatewayOptions,
): Promise<SourceInvocationActor> {
    const actor = context.invocation.actor;
    if (actor.kind !== "user" && actor.kind !== "administrator") {
        return actor;
    }
    if (!options.identities) {
        throw new SourceGatewayError("not_authorized", "Source identity authority is unavailable");
    }
    const subjectId = await options.identities.getOrCreate(
        { authorityId: context.route.installation.installation.authorityId },
        actor.subjectId,
    );
    if (subjectId === actor.subjectId) {
        throw new SourceGatewayError("not_authorized", "Source identity authority did not isolate the CMS subject");
    }
    return parseSourceInvocationActor({ kind: actor.kind, subjectId });
}
