import { repositoryBaseUrl } from "repository/repository-http/baseUrl";
import type { RepositoryFetch } from "repository/repository-http/getBytes";
import { PublishedSourceRepository } from "repository/exports/providers/sources/execution";
import { httpSourceReader } from "repository/exports/providers/sources/execution";

export type HttpProviderRepositoryOptions = Readonly<{ request?: RepositoryFetch; allowInsecureHttp?: boolean }>;
/** Source metadata is projected privately for existing schema and selection engines. */
export class HttpProviderRepository extends PublishedSourceRepository {
    constructor(id: string, baseUrl: string, options: HttpProviderRepositoryOptions = {}) {
        super(id, httpSourceReader(repositoryBaseUrl(baseUrl, "Source", options), options.request));
    }
}
