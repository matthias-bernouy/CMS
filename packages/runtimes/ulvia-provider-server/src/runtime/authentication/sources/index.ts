import type { MongoClient } from "mongodb";
import type { MongoSourceInstanceReader } from "./registry";
import { SourceCredentialAuthenticator } from "@bernouy/cms-gateway/source/credentials";
import type { SourceCredentialStore } from "@bernouy/cms-gateway/source/credentials";
import { parseSourceInstallationReference } from "@bernouy/ulvia-sources/runtime";
import type { SourceInstallationReference } from "@bernouy/ulvia-sources/runtime";
import { MongoSourceInstallationStore } from "@bernouy/repository/sources/runtime/mongo";
import { MongoSourceCatalogue } from "@bernouy/repository/sources/mongo";
import { instanceDatabaseName } from "../../stores/storageRoots";

/** Global encrypted selectors prove possession before tenant metadata or a business runtime is opened. */
export function createSourceInstanceAuthentication(options: {
    mongo: MongoClient;
    instances: Pick<MongoSourceInstanceReader, "get" | "current">;
    credentials: Pick<SourceCredentialStore, "findByKeyId" | "state" | "activeStateByKeyId">;
    paused(): boolean;
    nowSeconds?: () => number;
}) {
    const { mongo, credentials } = options;
    const get = options.instances.get.bind(options.instances);
    const current = options.instances.current.bind(options.instances);
    const paused = options.paused.bind(options);
    const nowSeconds = options.nowSeconds?.bind(options) ?? (() => Math.floor(Date.now() / 1000));
    const ready = async (id: string) => {
        const instance = await get(id);
        return !paused() && instance?.status === "ready" ? instance : null;
    };
    const active = async (id: string) => {
        const state = await current(id);
        return !paused() && state?.status === "ready" ? state : null;
    };
    const store = async (value: SourceInstallationReference) => {
        const reference = parseSourceInstallationReference(value);
        if (reference.siteId !== "default") {
            return null;
        }
        const instance = await active(reference.instanceId);
        if (!instance) {
            return null;
        }
        const db = mongo.db(instanceDatabaseName(instance.storageKey));
        const sources = new MongoSourceCatalogue(db);
        return new MongoSourceInstallationStore(
            db,
            { instanceId: reference.instanceId, siteId: reference.siteId },
            {
                get: sources.get.bind(sources),
                isSelectable: async (id, version) => Boolean(await sources.get(id, version)),
            },
            () => new Date(nowSeconds() * 1000).toISOString(),
        );
    };
    const authentication = new SourceCredentialAuthenticator({
        credentials,
        nowSeconds,
        active: async (reference) => reference.siteId === "default" && Boolean(await active(reference.instanceId)),
        installations: {
            get: async (reference) => (await store(reference))?.get(reference) ?? null,
            authorityState: async (references) => {
                if (references.length !== 1) {
                    throw new TypeError("Source ingress requires one exact installation authority");
                }
                const reference = parseSourceInstallationReference(references[0]);
                const current = await store(reference);
                return current
                    ? current.authorityState([reference])
                    : [{ reference, authorityDigest: null, revision: null }];
            },
        },
    });
    return Object.freeze({
        authentication,
        async invocation(token: string) {
            const proof = await authentication.authenticateInvocation(token);
            const instance = proof ? await ready(proof.claims.instanceId) : null;
            return proof && instance ? { proof, instance } : null;
        },
        async report(token: string) {
            const proof = await authentication.authenticateReport(token);
            const instance = proof?.identity.siteId === "default" ? await ready(proof.identity.instanceId) : null;
            return proof && instance ? { proof, instance } : null;
        },
        async returning(token: string) {
            const proof = await authentication.authenticateReturn(token);
            const instance = proof ? await ready(proof.credential.identity.instanceId) : null;
            return proof && instance ? { proof, instance } : null;
        },
    });
}
