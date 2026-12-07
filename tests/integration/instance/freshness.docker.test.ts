import { test } from "bun:test";
import { instanceContainers } from "./containers";
import { connectClient } from "./client";
import { exerciseMutationFreshness } from "./performance/freshness/mutations";
const images = {
    edge: process.env.ULVIA_INSTANCE_EDGE_DOCKER_IMAGE,
    provider: process.env.ULVIA_INSTANCE_PROVIDER_DOCKER_IMAGE,
};
const integration = Object.values(images).every(Boolean) ? test : test.skip;
integration(
    "completed collection, selection and file mutations are visible after an anonymous cache hit",
    async () => {
        const stack = await instanceContainers(images as Record<keyof typeof images, string>);
        let connection: Awaited<ReturnType<typeof connectClient>> | undefined;
        try {
            connection = await connectClient(stack.cmsUrl, stack.administrator);
            await connection.call("ulvia/cms.authoring", "configure-connection", { token: stack.repository.pat.token });
            await exerciseMutationFreshness(connection, stack.cmsUrl, {
                origin: stack.namedUrl,
                administrator: stack.administrator,
            });
        } catch (error) {
            throw new Error(`${String(error)}\n${await stack.diagnostics()}`);
        } finally {
            await connection?.browser.close();
            await stack.close();
        }
    },
    180_000,
);
