# Build a minimal collection source snapshot

Use this when `prepare-collection` needs a complete `sourceJson`, or when diagnostics mention missing Bloc definitions, translations, roots, slots or examples. This example contains one panel and one reusable example. It has no dependency, browser script, theme or binary asset.

## Complete example

The following JSON is the complete snapshot object. Serialize it once as the `sourceJson` argument. File contents remain strings; do not pass nested objects as `content`. Replace `your-namespace` with a namespace you are authorized to publish. If changing `guide-kit` or `your-hnamespace--guide-kit--panel`, update all corresponding IDs, paths and HTML references consistently.

```json
{
  "files": [
    {
      "path": "definition.json",
      "content": "{\"kind\":\"collection\",\"protocol\":\"ulvia-collection/v2\",\"schemaDialect\":\"ulvia-schema/v1\",\"publisherId\":\"your-namespace\",\"collectionId\":\"your-namespace/guide-kit\",\"version\":\"1.0.0\",\"name\":\"collection.name\",\"locale\":\"en\"}"
    },
    {
      "path": "translations/en/base.json",
      "content": "{\"collection.name\":\"Guide kit\",\"bloc.label\":\"Panel\",\"bloc.description\":\"A panel containing editable prose.\"}"
    },
    {
      "path": "blocs/your-hnamespace--guide-kit--panel/definition.json",
      "content": "{\"kind\":\"component\",\"id\":\"your-hnamespace--guide-kit--panel\",\"label\":\"bloc.label\",\"description\":\"bloc.description\",\"root\":{\"accepts\":[\"div\"]},\"slots\":{\"body\":{\"accepts\":[{\"kind\":\"native-content\",\"profile\":\"prose\"}]}},\"uses\":[],\"requires\":[],\"category\":\"bloc.label\"}"
    },
    {
      "path": "blocs/your-hnamespace--guide-kit--panel/markup.html",
      "content": "<section><slot name=\"body\"></slot></section>"
    },
    {
      "path": "blocs/your-hnamespace--guide-kit--panel/initial.html",
      "content": "<div cms-bloc=\"your-hnamespace--guide-kit--panel\"><p slot=\"body\">Documentation sample</p></div>"
    },
    {
      "path": "blocs/your-hnamespace--guide-kit--panel/presentation.html",
      "content": "<div cms-bloc=\"your-hnamespace--guide-kit--panel\"><p slot=\"body\">Documentation sample</p></div>"
    },
    {
      "path": "examples/panel/definition.json",
      "content": "{\"id\":\"panel\",\"label\":\"bloc.label\",\"description\":\"bloc.description\",\"previews\":[{\"id\":\"desktop\",\"frame\":{\"width\":640,\"height\":240}}]}"
    },
    {
      "path": "examples/panel/document.html",
      "content": "<div cms-bloc=\"your-hnamespace--guide-kit--panel\"><p slot=\"body\">Documentation sample</p></div>"
    }
  ]
}
```

The Bloc's `root.accepts` describes the native Page element carrying `cms-bloc`; here it is a `div`. The named `body` slot accepts prose and matches `slot="body"` on the example paragraph. The component's `markup.html` supplies its reusable rendering structure. `initial.html` is the insertion instance, with exactly one matching root. `presentation.html` is the complete standalone presentation and is required for listed Blocs; expand this minimal seed into explanations, variants and usage guidance. Hidden Blocs may omit a presentation. Usage examples remain independent collection documents and may combine several Blocs.

Translation keys used by labels, descriptions, category, subcategory and tags must exist in the locale catalogue. This deliberately small learning example has literal Page copy. Production reusable copy can use collection texts or business-data bindings; follow the collection's conventions. Site-specific copy may be edited after copying an example into a Page.

## Add theme colors and responsive styles

Extend the complete example above with the files below. Add the listed metadata
translations to `translations/en/base.json`; do not replace its existing keys.
Each `content` below is still a string. `theme/definition.json` lists category
IDs in order; `theme/colors.json` is named after its `id` and declares `entries`,
not `tokens`. Literal palette values belong in `defaults`, not Bloc paint CSS.

```json
{
  "translations": {
    "theme.label": "Guide theme",
    "theme.colors.label": "Colors",
    "theme.surface.label": "Surface",
    "theme.ink.label": "Text",
    "theme.accent.label": "Accent",
    "theme.on-accent.label": "Text on accent"
  },
  "files": [
    {
      "path": "theme/definition.json",
      "content": "{\"label\":\"theme.label\",\"categories\":[\"colors\"]}"
    },
    {
      "path": "theme/colors.json",
      "content": "{\"id\":\"colors\",\"label\":\"theme.colors.label\",\"entries\":[{\"id\":\"surface\",\"label\":\"theme.surface.label\",\"type\":\"color\",\"defaults\":{\"light\":\"#fff8ed\",\"dark\":\"#172822\"}},{\"id\":\"ink\",\"label\":\"theme.ink.label\",\"type\":\"color\",\"defaults\":{\"light\":\"#172822\",\"dark\":\"#fff8ed\"}},{\"id\":\"accent\",\"label\":\"theme.accent.label\",\"type\":\"color\",\"defaults\":{\"light\":\"#b84d31\",\"dark\":\"#efaa8d\"}},{\"id\":\"on-accent\",\"label\":\"theme.on-accent.label\",\"type\":\"color\",\"defaults\":{\"light\":\"#ffffff\",\"dark\":\"#172822\"}}]}"
    },
    {
      "path": "blocs/your-hnamespace--guide-kit--panel/style.css",
      "content": ":scope { display: block; padding: 3rem; background: var(--your-hnamespace--guide-kit--surface); color: var(--your-hnamespace--guide-kit--ink); font-family: sans-serif; } section { max-width: 70rem; margin-inline: auto; } p { font-size: clamp(1rem, 3vw, 1.5rem); line-height: 1.5; } @media (max-width: 600px) { :scope { padding: 1.25rem; } }"
    }
  ]
}
```

This extension object is a guide convenience: merge `translations` into the
existing translation file and append `files` to the snapshot before serializing
`sourceJson`. Do not send the extension object as the collection snapshot.
Add another named category file and list its ID when grouping other tokens.
Every metadata label must resolve in the collection's default locale.

For `publisherId: "your-namespace"` and `collectionId: "your-namespace/guide-kit"`,
the runtime prefix is `your-hnamespace--guide-kit`: publisher hyphens become
`-h` and publisher dots become `-d`; the collection name stays unchanged.
Use that exact prefix for local token variables and Bloc IDs. For example,
`courtside-lab/reference` uses `courtside-hlab--reference`. A local token is
available to that collection's Bloc CSS; importing another collection requires
explicit dependencies and exact exported token IDs.

Use native roots and declared slots for editable copy. Component CSS may style
its fixed markup and its owned root with `:scope`; it is automatically scoped.
Do not use `:host`, inline styles, document-wide overrides or injected style
scripts. Add desktop and mobile entries to an example's `previews` array, each
with an explicit `id` and `{width,height}` frame. Prepare the smallest candidate
once the format is known, then use actual diagnostics to correct it; repeatedly
searching the same guide is not a validation step.

## Editable headings and layout slots

A retained Heading component can use `root.accepts: ["h1", "h2", "h3"]`,
`markup.html` containing `<slot></slot>`, and this default slot:

```json
{"slots":{"":{"accepts":[{"kind":"native-content","profile":"phrasing"}],"min":1}}}
```

Keep the component's ordinary metadata, translations, examples and empty
`requires`/`uses` lists as in the complete example. A layout can accept that
Heading through a named slot with
`accepts: [{"kind":"component","tag":"your-hnamespace--guide-kit--heading"}]`.
The Page/example then owns the actual wording:
`<h1 slot="heading" cms-bloc="your-hnamespace--guide-kit--heading">Editable title</h1>`.
A retained component has `kind: "component"`; a composition replaces its host
and does not carry its own styles or settings.

Use `{"kind":"native-content","profile":"prose"}` for rich prose and
`{"kind":"native-content","profile":"inline"}` for inline actions.
A layout accepting arbitrary retained components uses `{"kind":"any-component"}`.
A slot with `min: 1, max: 1` requires exactly one accepted child; omitted bounds
allow the domain defaults. Define a contract for each editable child rather than
placing headings directly in a composition's fixed markup.

Declare `uses` for Bloc references in fixed `markup.html`; do not turn an
accepted Page-authored child into a fixed instance merely to satisfy `uses`.
Keep Page copy, URLs and repeated item order in the example/Page document.
For mobile navigation, a native `details`/`summary` disclosure can avoid a browser
script when its interaction and accessibility suit the design. Capture actual
examples at both declared widths; a valid preparation alone proves no fidelity.

## Optional JavaScript behavior

Official and third-party collections use the same behavior source format. For a
Bloc with `"kind": "component"`, add `blocs/<bloc-id>/bloc.ts` beside
`definition.json`, `markup.html` and optional `style.css`. The exact entry filename
is lowercase `bloc.ts`. Additional TypeScript modules belong in
`blocs/<bloc-id>/runtime/**/*.ts` and can be imported with relative paths such as
`import { helper } from "./runtime/helper"`. They need the `bloc.ts` entry to run.
Compositions cannot own behavior, styles or settings.

For an interactive version of the panel above, replace its `markup.html` with:

```html
<section>
    <button type="button" data-panel-toggle aria-expanded="true">{{ cms.i18n.your-namespace/guide-kit.toggle-content }}</button>
    <div data-panel-content><slot name="body"></slot></div>
</section>
```

Add these entries to the snapshot's `files` array for the button's reusable text:

```json
[
  {"path":"translations/en/behavior.json","content":"{\"text.toggle.label\":\"Toggle content\"}"},
  {"path":"texts/definitions/behavior.json","content":"[{\"id\":\"toggle-content\",\"category\":\"bloc.label\",\"group\":\"bloc.label\",\"label\":\"text.toggle.label\"}]"},
  {"path":"texts/locales/en/behavior.json","content":"{\"toggle-content\":\"Toggle content\"}"}
]
```

Add this TypeScript as the string `content` of the snapshot file
`blocs/your-hnamespace--guide-kit--panel/bloc.ts`:

```ts
export function mount(root: HTMLElement): () => void {
    const button = root.querySelector<HTMLButtonElement>("[data-panel-toggle]");
    const content = root.querySelector<HTMLElement>("[data-panel-content]");
    const onClick = () => {
        if (button && content) {
            content.hidden = !content.hidden;
            button.setAttribute("aria-expanded", String(!content.hidden));
        }
    };
    button?.addEventListener("click", onClick);
    return () => button?.removeEventListener("click", onClick);
}
```

Export the named `mount(root)` function directly from `bloc.ts`. It receives the
native element carrying `cms-bloc`; return cleanup for listeners or observers.
Preparation compiles the entry and its imported modules into `runtime.viewJS`
with the required browser ABI and automatic Bloc registration. Keep `runtime`,
`markup` and `style` out of the source `definition.json`.

Filenames such as `view.ts`, `view.js`, `behavior.js`, `behavior.ts`, `script.ts`
and `index.js`, and directories such as `view/` and `behavior/`, are unsupported
at the Bloc root. Use `bloc.ts` and `runtime/` instead. Behavior still follows
the [authoring restrictions and browser-code review](../collection-authoring.md).

## Binary assets from site files or a release

Keep file bytes out of textual tool arguments. After a successful workspace upload, add an exact immutable file generation to the snapshot's optional `assets` array:

```json
{"path":"assets/notice.txt","fileId":"<returned-file-id>","generation":"<returned-generation>"}
```

Do not also include that path in `files`. Use lowercase asset paths and a supported file extension. Do not put an `assets` declaration in `definition.json`; assets are discovered from the snapshot's materialized `assets/` files. In Page/example HTML, an asset URL can be referenced as `{{ cms.asset.your-namespace/guide-kit.notice.txt }}`.

Retained sources replace temporary site-file references with exact published asset references:

```json
{"path":"assets/notice.txt","publisherId":"<publisher>","collectionId":"your-namespace/guide-kit","version":"1.0.0","releaseDigest":"sha256:<digest>","assetId":"notice.txt"}
```

Keep those references when preparing the next version. Each asset uses either the file reference or the release reference, never both. A signed download URL is not an immutable asset reference. Publishing a collection intentionally makes its packaged assets available as release resources, even if the original workspace file was private.

## Validate and recover

The official Provider limits source JSON to 8 MiB UTF-8, 16,384 files including binary references, and 1,024 binary references. Paths are relative, cannot overlap by case or traverse directories, and include a root `definition.json`. Each text file is bounded to 1 MiB UTF-8 in both CLI capture and CMS preparation. Collection assets are limited to 10 MiB each and 50 MiB combined, independently of the source JSON budget. Collections admit up to 1,024 Blocs, 8,192 texts and 8,192 theme tokens. Each locale may define up to 65,536 metadata translation messages.

Keep source-only example files under `examples/`, not `default.html`. Collections do not define site Pages, and authored `migrations/` are unsupported. Treat `valid: false` and its diagnostics as a failed preparation even when the tool itself returned successfully. Correct sources, prepare again, then follow [publication and installation](../collection-authoring.md).
