import { officialSnapshot } from "../../../packages/surfaces/ulvia-provider/tests/officialSourcesFixture";
import { InMemoryReleaseCatalogue } from "@bernouy/repository/contracts/catalogue";

export async function officialContractDocuments(): Promise<Array<{ name: string; json: string }>> {
    return (await officialContractAdmissions()).map((api) => ({
        name: api.release.contractId.split("/")[1]!,
        json: api.canonicalJson,
    }));
}
export async function officialContractAdmissions() {
    return (await officialSnapshot()).contracts.filter((api) => api.release.contractId.startsWith("ulvia/cms."));
}
export async function officialContractCatalogue(): Promise<InMemoryReleaseCatalogue> {
    const catalogue = new InMemoryReleaseCatalogue();
    for (const admission of await officialContractAdmissions()) {
        await catalogue.publish(admission);
    }
    return catalogue;
}
