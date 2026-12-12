import {
    CollectionSourceValidationError,
    validateSource,
    readSourceJson,
} from "repository/collections/tooling/diagnostics/source";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { buildCollectionBloc } from "repository/collections/tooling/buildCollectionBloc";
import { compileBlocStyle } from "repository/collections/core/validation/styles/compile";
import { discoverCollectionBlocSources, type BlocSource } from "repository/collections/tooling/authoring/blocDiscovery";
import { readSourceEntries, scanFileSourceTree } from "repository/repository/authoring/sourceTree";

/** Discover recursively grouped Bloc folders and compile them without path-derived identity. */
export async function loadCollectionBlocs(directory: string): Promise<unknown[]> {
    const sources = await discoverCollectionBlocSources(directory);
    const byId = new Map<string, string>();
    for (const source of sources) {
        const previous = byId.get(source.id);
        if (previous) {
            throw new CollectionSourceValidationError(
                `Bloc ${JSON.stringify(source.id)} is declared by both ${previous} and ${source.relativePath}`,
            );
        }
        byId.set(source.id, source.relativePath);
    }
    const blocs = [];
    for (const source of sources.sort((left, right) => left.id.localeCompare(right.id))) {
        blocs.push(await compileBlocSource(source));
    }
    return blocs;
}

async function compileBlocSource(source: BlocSource): Promise<unknown> {
    const { definition, id, root } = source;
    if (["markup", "style", "runtime", "defaultContent"].some((key) => Object.hasOwn(definition, key))) {
        throw new CollectionSourceValidationError(`Bloc ${id} must keep markup, CSS and JavaScript in separate files`);
    }
    const documents: Record<string, { html: string }> = {};
    for (const [filename, field] of [
        ["initial.html", "initialDocument"],
        ["presentation.html", "presentation"],
    ]) {
        if (Object.hasOwn(definition, field!)) {
            throw new CollectionSourceValidationError(`Bloc ${id} must keep ${field} in ${filename}`);
        }
        const file = Bun.file(join(root, filename!));
        if (await file.exists()) {
            documents[field!] = { html: (await file.text()).trim() };
        }
    }
    const markupFile = Bun.file(join(root, "markup.html"));
    const style = Bun.file(join(root, "style.css"));
    const script = Bun.file(join(root, "bloc.ts"));
    const settingsRoot = join(root, "settings");
    const runtimeRoot = join(root, "runtime");
    const settingsFile = Bun.file(join(settingsRoot, "definition.json"));
    const hasSettingsDirectory = await directoryExists(settingsRoot);
    const runtimeSources = await loadRuntimeSources(runtimeRoot, id);
    if (hasSettingsDirectory) {
        const entries = await readSourceEntries(settingsRoot);
        if (entries.length !== 1 || entries[0]!.name !== "definition.json" || !entries[0]!.isFile()) {
            throw new CollectionSourceValidationError(`Bloc ${id} settings must contain only definition.json`);
        }
    }
    if (hasSettingsDirectory && Object.hasOwn(definition, "settings")) {
        throw new CollectionSourceValidationError(`Bloc ${id} must declare settings in only one place`);
    }
    if (!(await markupFile.exists())) {
        throw new CollectionSourceValidationError(`Bloc ${id} requires markup.html`);
    }
    const markup = (await markupFile.text()).trim();
    if (definition.kind === "composition") {
        if (
            (await style.exists()) ||
            (await script.exists()) ||
            Object.keys(runtimeSources).length > 0 ||
            hasSettingsDirectory
        ) {
            throw new CollectionSourceValidationError(`Composition ${id} cannot own behavior, styles or settings`);
        }
        return { ...definition, ...documents, markup };
    }
    if (definition.kind !== "component") {
        throw new CollectionSourceValidationError(`Bloc ${id} kind must be component or composition`);
    }
    const css = (await style.exists()) ? (await style.text()).trim() : undefined;
    validateSource(`blocs/${source.relativePath}/style.css`, () => compileBlocStyle(id, css ?? ""));
    const compiled = (await script.exists())
        ? await buildCollectionBloc({
              tag: id,
              viewSource: await script.text(),
              source: {
                  ...runtimeSources,
              },
              viewPath: "bloc.ts",
              uses: Array.isArray(definition.uses) ? (definition.uses as string[]) : [],
          }).catch((cause) => {
              if (cause instanceof CollectionSourceValidationError) {
                  throw new CollectionSourceValidationError(
                      cause.message,
                      `blocs/${source.relativePath}/${cause.path ?? "bloc.ts"}`,
                      { cause },
                      cause.rule,
                  );
              }
              throw cause;
          })
        : undefined;
    return {
        ...definition,
        ...documents,
        ...(hasSettingsDirectory
            ? { settings: await readSourceJson(settingsFile, `blocs/${source.relativePath}/settings/definition.json`) }
            : {}),
        markup,
        ...(css ? { style: css } : {}),
        ...(compiled ? { runtime: { browserAbi: compiled.browserAbi, viewJS: compiled.viewJS } } : {}),
    };
}

async function loadRuntimeSources(root: string, blocId: string): Promise<Record<string, string>> {
    const files = await scanFileSourceTree(root);
    const sources: Record<string, string> = {};
    for (const file of files) {
        if (!file.relativePath.endsWith(".ts")) {
            throw new CollectionSourceValidationError(
                `Bloc ${blocId} runtime may contain only TypeScript files: ${file.relativePath}`,
            );
        }
        sources[`runtime/${file.relativePath}`] = Buffer.from(await Bun.file(file.absolutePath).bytes()).toString(
            "base64",
        );
    }
    return sources;
}

async function directoryExists(directory: string): Promise<boolean> {
    try {
        return (await stat(directory)).isDirectory();
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
            return false;
        }
        throw error;
    }
}
