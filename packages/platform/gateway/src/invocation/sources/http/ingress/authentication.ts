import type { SourceHttpAuthentication } from "./interfaces";
import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import { fields } from "cms-gateway/protocol/source/fields";
import { gatewayActor } from "../../core/capture/actor";

/** Host authentication data must not change while routing awaits mutable state. */
export function captureHttpAuthentication(value: SourceHttpAuthentication): SourceHttpAuthentication {
    const row = fields(
        parseStrictJson(canonicalizeIJson(value), 16_384, 16),
        ["actor"],
        ["actorCredential", "trace", "eventCausation"],
    );
    return deepFreeze({ ...row, actor: gatewayActor(row.actor) }) as SourceHttpAuthentication;
}
