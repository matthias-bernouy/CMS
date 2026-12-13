import { visualFixture } from "./fixture";
const f = await visualFixture();
try {
    const checkpoint = f.record.checkpoint;
    console.log(
        JSON.stringify(
            {
                status: checkpoint.status,
                steps: checkpoint.steps,
                observations: checkpoint.observations
                    .slice(-3)
                    .map((o: { executionId?: string; code?: string; output?: string; review?: string }) => ({
                        executionId: o.executionId,
                        code: o.code?.slice(0, 1000),
                        output: o.output?.slice(0, 4000),
                        review: o.review,
                    })),
            },
            null,
            2,
        ),
    );
} finally {
    await f.mongo.close();
}
