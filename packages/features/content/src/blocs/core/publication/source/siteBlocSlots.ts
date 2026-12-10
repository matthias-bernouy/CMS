import type { SiteBlocSnapshot } from "content/blocs/interfaces/blocs";
import type { PageSlot } from "content/pages/interfaces/document";

/** Project validated authoring slots into the public contract using their actual HTML slot names. */
export function siteBlocSlotContracts(snapshot: Pick<SiteBlocSnapshot, "slots">): Record<string, PageSlot> {
    return Object.fromEntries(
        snapshot.slots.map(({ slot, accepts, min, max }) => [
            slot ?? "",
            {
                accepts: structuredClone(accepts),
                ...(min === undefined ? {} : { min }),
                ...(max === undefined ? {} : { max }),
            },
        ]),
    );
}
