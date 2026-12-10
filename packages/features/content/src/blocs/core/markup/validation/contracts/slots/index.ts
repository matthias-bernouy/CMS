import type { PageBlocContract } from "content/pages/interfaces/document";
import type { ContentDiagnostic } from "content/application/interfaces/diagnostics";
import { SlotRefusal, nodePath } from "./diagnostics";
import { SlotValidation } from "./validation";
type ElementHost = Element & { readonly children: HTMLCollectionOf<ElementHost> };
export function blocHostContractIssue(
    host: ElementHost,
    bloc: PageBlocContract,
    known: ReadonlyMap<string, PageBlocContract>,
    unresolved: ReadonlySet<string> = new Set(),
    templates = false,
    ownedNative = false,
    owner?: PageBlocContract,
): ContentDiagnostic | null {
    return createSlotValidator(known, unresolved, templates, ownedNative, owner)(host, bloc);
}

export function createSlotValidator(
    known: ReadonlyMap<string, PageBlocContract>,
    unresolved: ReadonlySet<string> = new Set(),
    templates = false,
    ownedNative = false,
    owner?: PageBlocContract,
) {
    const validation = new SlotValidation(known, unresolved, templates, ownedNative, owner);
    return (host: ElementHost, bloc: PageBlocContract): ContentDiagnostic | null => {
        validation.resetSources();
        try {
            validation.check(host, bloc, nodePath(host), 0);
            return null;
        } catch (error) {
            if (error instanceof SlotRefusal) {
                return error.diagnostic;
            }
            throw error;
        }
    };
}
