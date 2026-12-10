import type { PageBlocContract, PageSlot } from "content/pages/interfaces/document";
import { compositionResolver } from "./composition";
import { SlotRefusal, slotDiagnostic } from "./diagnostics";
import { slotItem, type Count } from "./consumption";
import { pageBlocHostAttributesIssue } from "../hostAttributes";
import { managedNativeElementContractIssue } from "content/blocs/core/markup/validation/managedNativeElements";
export class SlotValidation {
    private work = 0;
    private assemblyDepth = 0;
    private readonly generated = new WeakSet<Element>();
    private characters = 4 * 1024 * 1024;
    private resolve?: ReturnType<typeof compositionResolver>;
    private readonly sources = new Set<string>();
    constructor(
        readonly known: ReadonlyMap<string, PageBlocContract>,
        readonly unresolved: ReadonlySet<string>,
        readonly templates: boolean,
        readonly ownedNative: boolean,
        readonly owner?: PageBlocContract,
    ) {}

    refuse(code: string, message: string, bloc: PageBlocContract, path: string, resources: string[] = []): never {
        throw new SlotRefusal(
            slotDiagnostic(code, message, bloc.id, path, [
                ...resources,
                ...(this.owner ? [this.owner.id] : []),
                ...this.sources,
            ]),
        );
    }

    resetSources(): void {
        this.sources.clear();
    }

    get nativeOwned(): boolean {
        // Projected Page inputs are checked before assembly adopts the existing fixed-markup native policy.
        return this.ownedNative || this.assemblyDepth > 0;
    }

    private inAssembly<T>(operation: () => T): T {
        this.assemblyDepth++;
        try {
            return operation();
        } finally {
            this.assemblyDepth--;
        }
    }

    check(host: Element, bloc: PageBlocContract, path: string, depth: number): void {
        if (this.generated.has(host) && !this.assemblyDepth) {
            return this.inAssembly(() => this.check(host, bloc, path, depth));
        }
        this.inputs(host, bloc, path, depth);
        if (bloc.kind === "composition" && !this.templates) {
            for (const node of this.output(host, bloc, path, depth)) {
                if (node.nodeType !== 1) {
                    continue;
                }
                const root = node as Element;
                for (const element of [root, ...Array.from(root.querySelectorAll("[cms-bloc]"))]) {
                    if (element !== root && element.parentElement?.closest("[cms-bloc]")) {
                        continue;
                    }
                    const target = this.known.get(element.getAttribute("cms-bloc") ?? "");
                    if (target) {
                        this.check(element, target, path, depth + 1);
                    }
                }
            }
        }
    }

    private inputs(host: Element, bloc: PageBlocContract, path: string, depth: number): void {
        this.consume(bloc, path, depth);
        const hostIssue =
            pageBlocHostAttributesIssue(
                Object.fromEntries(Array.from(host.attributes).map(({ name, value }) => [name, value])),
                bloc,
                true,
                true,
                true,
                host.localName,
            ) ?? managedNativeElementContractIssue(host, bloc.root, true);
        if (hostIssue) {
            this.refuse("bloc.host", hostIssue, bloc, path);
        }
        const counts = new Map<string, Count>();
        for (const [index, node] of Array.from(host.childNodes).entries()) {
            if (node.nodeType !== 1 && !(node.nodeType === 3 && node.textContent?.trim())) {
                continue;
            }
            const name = node.nodeType === 1 ? ((node as Element).getAttribute("slot") ?? "") : "";
            const slot = bloc.slots?.[name];
            if (!slot) {
                this.refuse(
                    "slot.undeclared",
                    `<${bloc.id}> direct parent does not declare slot target ${JSON.stringify(name || "(default)")}`,
                    bloc,
                    `${path}/${index}`,
                );
            }
            const count = this.item(node, slot, bloc, `${path}/${index}`, depth + 1, name);
            const total = counts.get(name) ?? { min: 0, max: 0 };
            counts.set(name, { min: total.min + count.min, max: total.max + count.max });
        }
        for (const [name, slot] of Object.entries(bloc.slots ?? {})) {
            const count = counts.get(name) ?? { min: 0, max: 0 };
            if ((this.templates ? count.max : count.min) < (slot.min ?? 0)) {
                this.refuse(
                    "slot.min",
                    `<${bloc.id}> slot ${JSON.stringify(name)} requires at least ${slot.min} item(s); received minimum ${count.min}`,
                    bloc,
                    path,
                );
            }
            if ((this.templates ? count.min : count.max) > (slot.max ?? Infinity)) {
                this.refuse(
                    "slot.max",
                    `<${bloc.id}> slot ${JSON.stringify(name)} accepts at most ${slot.max} item(s); received maximum ${count.max}`,
                    bloc,
                    path,
                );
            }
        }
    }

    item(node: Node, slot: PageSlot, parent: PageBlocContract, path: string, depth: number, name: string): Count {
        return slotItem(this, node, slot, parent, path, depth, name);
    }

    consume(bloc: PageBlocContract, path: string, depth: number): void {
        if (depth > 64 || ++this.work > 50_000) {
            this.refuse("composition.budget", "Slot resolution exceeds its depth or work budget.", bloc, path);
        }
    }

    output(host: Element, bloc: PageBlocContract, path: string, depth: number): Node[] {
        this.sources.add(bloc.id);
        if (bloc.markupHTML === undefined) {
            this.refuse("composition.unavailable", `Composition <${bloc.id}> has no available assembly.`, bloc, path);
        }
        try {
            this.resolve ??= compositionResolver(this.known);
            this.inputs(host, bloc, path, depth);
            const nodes = this.inAssembly(() =>
                this.resolve!(host, (instance) => {
                    const target = this.known.get(instance.getAttribute("cms-bloc") ?? "")!;
                    this.characters -= (target.markupHTML?.length ?? 0) + instance.innerHTML.length;
                    if (this.characters < 0) {
                        this.refuse(
                            "composition.budget",
                            "Composition resolution exceeds its character work budget.",
                            target,
                            path,
                        );
                    }
                    this.sources.add(target.id);
                    this.inputs(instance, target, path, depth + 1);
                }),
            );
            for (const node of nodes) {
                if (node.nodeType === 1) {
                    const root = node as Element;
                    for (const element of [root, ...Array.from(root.querySelectorAll("*"))]) {
                        this.generated.add(element);
                    }
                }
            }
            return nodes;
        } catch (error) {
            if (error instanceof SlotRefusal) {
                throw error;
            }
            this.refuse(
                "composition.budget",
                "Composition expansion exceeded its safety budget or contains recursive dependencies.",
                bloc,
                path,
            );
        }
    }
}
