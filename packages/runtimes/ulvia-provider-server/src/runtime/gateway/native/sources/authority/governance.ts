import type { AccessServices } from "@bernouy/auth/feature";
import { MongoAdministratorGrantStore } from "@bernouy/cms-gateway/access/mongo";
import type { Db } from "mongodb";
import type { createNativeSourceGateway } from "..";

/** Core-owned grants and native aliases, independently of predecessor Gateway installations and selections. */
export function nativeAccessGovernance(
    db: Db,
    identities: Pick<Awaited<ReturnType<typeof createNativeSourceGateway>>["identities"], "resolve">,
    authorityId: string,
): AccessServices["governance"] {
    const grants = new MongoAdministratorGrantStore(db);
    const resolve = identities.resolve.bind(identities);
    return Object.freeze({
        administrators: Object.freeze({
            get: grants.get.bind(grants),
            canRevoke: grants.canRevoke.bind(grants),
            set: grants.set.bind(grants),
        }),
        identities: Object.freeze({
            // The SDK's private v1 context field retains its label; the issuer is the exact mounted Source authority.
            resolve: (issuer: { readonly providerId: string }, alias: string) =>
                issuer.providerId === authorityId ? resolve({ authorityId }, alias) : Promise.resolve(null),
        }),
    });
}
