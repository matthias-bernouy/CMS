import type { SourceAuthorizedInvocation, SourceGatewayOptions } from "../interfaces/ports";
import type { GatewayResult } from "cms-gateway/invocation/interfaces/Invocation";
import { sourceDelegationInputBytes } from "./bytes";
import { sourceDelegationCloser, sourceDelegationResultStream } from "./lifetime";
import { captureDelegationLease } from "./proof";

/** Local lifetime state never enters claims or persisted capability input. */
export async function sourceDelegationDispatch(
    context: SourceAuthorizedInvocation,
    input: Readonly<Record<string, unknown>>,
    requestId: string,
    options: SourceGatewayOptions,
    deadline: number,
) {
    const proof = context.delegation;
    const browser =
        context.invocation.actor.kind === "anonymous" ||
        context.invocation.actor.kind === "user" ||
        context.invocation.actor.kind === "administrator";
    const issued =
        !proof && browser && options.delegations
            ? await options.delegations.issue({
                  route: context.route,
                  actor: context.invocation.actor as Extract<
                      typeof context.invocation.actor,
                      { kind: "anonymous" | "user" | "administrator" }
                  >,
                  requestId,
                  capabilityId: context.capability.id,
                  deadline,
              })
            : null;
    const lease = issued ? captureDelegationLease(issued) : null;
    const close = lease ? sourceDelegationCloser(options, lease, requestId) : async () => undefined;
    let held = false;
    const fields = proof
        ? {
              origin: Object.freeze({ ...proof.origin, ...proof.root }),
              rootRequestId: proof.rootRequestId,
              leaseExpiresAt: proof.expiresAt,
          }
        : lease
          ? {
                delegation: Object.freeze({ ticket: lease.ticket, expiresAt: lease.expiresAt }),
                leaseExpiresAt: lease.expiresAt,
            }
          : {};
    return {
        fields: Object.freeze(fields),
        async beforeDispatch() {
            if (proof) {
                await proof.consume(sourceDelegationInputBytes(context, input));
            } else {
                await lease?.assertCurrent();
            }
        },
        async assertCurrent() {
            if (proof) {
                await proof.assertCurrent();
            } else {
                await lease?.assertCurrent();
            }
        },
        hold(result: GatewayResult): GatewayResult {
            if (lease && result.kind === "binary" && !context.invocation.metadataOnly) {
                held = true;
                return Object.freeze({ ...result, stream: sourceDelegationResultStream(result.stream, close) });
            }
            return result;
        },
        async close() {
            if (!held) {
                await close();
            }
        },
    };
}
