import { SubmissionEventWorker, FormsService, SubmissionService } from "@bernouy/forms";
import type { FormsServices, FormsRepository, FormsSubmissionEvents } from "@bernouy/forms";
import { withSiteWriteFence } from "@bernouy/repository/upgrades";
import type { ProviderStores } from "../../stores/providerStores";
import { formsRepository } from "./repository";

/** One owner for lazy persistence, durable submissions and their retained publication worker. */
export function formsRuntime(
    stores: ProviderStores,
    principal: FormsServices["principal"],
    bindEvents: (
        repository: FormsRepository,
    ) =>
        | { publication: FormsSubmissionEvents; captureInitiator: NonNullable<FormsServices["captureInitiator"]> }
        | undefined,
) {
    const storage = formsRepository(stores.db);
    const store = storage.repository;
    const events = bindEvents(store);
    const forms = withSiteWriteFence(new FormsService(store, Date.now), stores.upgradeStorage, "default", [
        "create",
        "update",
        "publish",
        "availability",
        "archive",
    ]);
    const worker = new SubmissionEventWorker(store, events?.publication);
    const services: FormsServices = {
        forms,
        principal,
        captureInitiator: events?.captureInitiator,
        submissions: new SubmissionService(store, forms, Date.now, events?.publication),
    };
    return {
        services,
        async tick() {
            return (await storage.hasWork()) ? worker.tick() : 0;
        },
        async stop() {
            await worker.stop();
        },
    };
}
