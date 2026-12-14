import { createHash } from "node:crypto";
import { MongoServerError } from "mongodb";
import type { Db } from "mongodb";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import { assertSourceScope, parseSourceInstallationReference } from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { SourceHttpExchange } from "@bernouy/cms-gateway/source/http";
import { SourceGatewayError } from "@bernouy/cms-gateway/source";

/** Only the local lease broker can report a depleted window before sending any bytes. */
export class SourceMachineWindowExhausted extends SourceGatewayError {
    constructor() {
        super("rate_limited", "Source machine budget exhausted");
    }
}

/** Durable machine budgets are isolated by full realm/Source/installation, never a bare installation ID. */
export class NativeSourceMachineBudget {
    readonly #rows;
    readonly #scope;
    constructor(
        db: Db,
        scope: SourceScope,
        private readonly now: () => number,
    ) {
        assertSourceScope(scope, scope);
        this.#scope = Object.freeze({ instanceId: scope.instanceId, siteId: scope.siteId });
        this.#rows = db.collection<{ _id: string; format: string; calls: number; bytes: number; expiresAt: Date }>(
            "cms_source_capability_usage",
        );
    }
    async init() {
        await this.#rows.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    }
    async consume(request: SourceHttpExchange) {
        const actor = request.claims.actor;
        if (actor.kind !== "source") {
            return;
        }
        if (request.claims.instanceId !== this.#scope.instanceId || request.claims.siteId !== this.#scope.siteId) {
            throw new SourceGatewayError("not_authorized", "Machine budget escaped its Source realm");
        }
        const reference = parseSourceInstallationReference({
            ...this.#scope,
            sourceId: actor.source.sourceId,
            installationId: actor.installationId,
        });
        if (
            request.contentLength !== undefined &&
            (!Number.isSafeInteger(request.contentLength) ||
                request.contentLength < 0 ||
                request.contentLength > request.bodyLimit)
        ) {
            throw new TypeError("Invalid native Source machine body length");
        }
        const bytes =
            Buffer.byteLength(request.pathAndQuery) +
            (typeof request.body === "string"
                ? Buffer.byteLength(request.body)
                : request.body
                  ? (request.contentLength ?? request.bodyLimit)
                  : 0);
        const now = this.now();
        if (
            !Number.isSafeInteger(bytes) ||
            bytes < 0 ||
            !Number.isSafeInteger(now) ||
            now < 0 ||
            now > 8_640_000_000_000_000 - 120_000
        ) {
            throw new TypeError("Invalid native Source machine budget");
        }
        const minute = Math.floor(now / 60_000);
        if (
            !(await this.hit(reference, minute, bytes, 120, 8 * 1024 * 1024)) ||
            !(await this.hit(this.#scope, minute, bytes, 1000, 16 * 1024 * 1024))
        ) {
            throw new SourceMachineWindowExhausted();
        }
    }
    private async hit(identity: object, minute: number, bytes: number, calls: number, limit: number) {
        if (bytes > limit) {
            throw new SourceGatewayError("rate_limited", "Request exceeds the entire Source machine budget");
        }
        const id = createHash("sha256")
            .update("ulvia-source-machine-budget/v1\0")
            .update(canonicalizeIJson(identity))
            .update(`\0${minute}`)
            .digest("hex");
        const expiresAt = new Date((minute + 2) * 60_000);
        try {
            const result = await this.#rows.findOneAndUpdate(
                {
                    _id: id,
                    format: { $eq: "ulvia-source-machine-budget/v1", $type: "string", $not: { $type: "array" } },
                    expiresAt: { $eq: expiresAt, $type: "date", $not: { $type: "array" } },
                    calls: { $type: "int", $not: { $type: "array" }, $gte: 0, $lt: calls },
                    bytes: { $type: "int", $not: { $type: "array" }, $gte: 0, $lte: limit - bytes },
                },
                { $inc: { calls: 1, bytes }, $setOnInsert: { format: "ulvia-source-machine-budget/v1", expiresAt } },
                {
                    upsert: true,
                    returnDocument: "after",
                    projection: { _id: 1 },
                    writeConcern: { w: "majority", j: true },
                    maxTimeMS: 2000,
                },
            );
            return Boolean(result);
        } catch (error) {
            // Exhausted or corrupt existing windows cannot match the bounded update or be replaced.
            if (error instanceof MongoServerError && error.code === 11000) {
                return false;
            }
            throw error;
        }
    }
}
