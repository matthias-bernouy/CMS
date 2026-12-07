import { expect, test } from "bun:test";
import { createNovelFixture } from "../../../../infra/client-agent/novel/fixture";
test("a fresh contract, input field and binding are discoverable and validated without aliases", async () => {
    const { fixture: f, target } = await createNovelFixture();
    try {
        const found = await f.client.search("label echo");
        expect(found.items[0]).toMatchObject({ contractId: target.contractId, id: target.capabilityId });
        const help = await f.client.help(target.contractId, target.capabilityId);
        expect(help.input.required).toEqual([target.field]);
        await expect(
            f.client.call(target.contractId, target.capabilityId, { term: target.label }),
        ).rejects.toBeInstanceOf(TypeError);
        expect(f.calls()).toBe(0);
        const output = await f.client.call(target.contractId, target.capabilityId, { [target.field]: target.label });
        expect(output).toEqual({ items: [target.label] });
        expect(f.inputs).toEqual([{ [target.field]: target.label }]);
        f.demote();
        await expect(
            f.client.call(target.contractId, target.capabilityId, { [target.field]: target.label }),
        ).rejects.toMatchObject({ status: 403 });
        expect(f.calls()).toBe(1);
    } finally {
        f.close();
    }
});
