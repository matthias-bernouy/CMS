import type { CollectionExample } from "../../interfaces/CollectionExample";
import type { CollectionRelease } from "../../interfaces/CollectionRelease";
import { parseHTML } from "linkedom";
import { resolveCollectionTranslation } from "../../core/texts/translationCatalogue";

/** Preview documents never activate authored capability queries or mutations. */
export function prepareDemonstrationBody(body: ParentNode): void {
    for (const element of body.querySelectorAll("*")) {
        for (const attribute of [...element.attributes]) {
            if (/^cms-(?:query|queries|mutation)(?:-|$)/.test(attribute.name)) {
                element.removeAttribute(attribute.name);
            }
        }
        if (element.localName === "template") {
            prepareDemonstrationBody((element as HTMLTemplateElement).content);
        }
    }
}

export function viewerAssets(
    release: CollectionRelease,
    example: CollectionExample,
    locale: string,
    filename = `${example.id}--viewer.js`,
): ReadonlyMap<string, Blob> {
    const { document } = parseHTML(`<body>${example.document.html}</body>`);
    const controls = (example.controls ?? []).map(({ target, setting }) => {
        const node = [...document.querySelectorAll("[id]")].find((node) => node.id === target);
        const bloc = release.blocs.find(({ id }) => id === node?.getAttribute("cms-bloc"));
        const declaration = bloc?.kind === "component" ? bloc.settings?.find(({ id }) => id === setting) : undefined;
        if (!declaration) {
            throw new TypeError("Example control is unavailable");
        }
        return {
            target,
            ...declaration,
            label: resolveCollectionTranslation(release, declaration.label, locale),
            options:
                declaration.control.kind === "select" || declaration.control.kind === "segmented"
                    ? declaration.control.options.map((option) => ({
                          ...option,
                          label: resolveCollectionTranslation(release, option.label, locale),
                      }))
                    : undefined,
        };
    });
    const script = `const controls=${JSON.stringify(controls).replaceAll("<", "\\u003c")};
document.addEventListener("submit",event=>event.preventDefault(),true);
if(controls.length){
 const tools=document.createElement("div");tools.setAttribute("data-ulvia-example-controls","");tools.setAttribute("role","group");tools.setAttribute("aria-label","Example settings");
 for(const setting of controls){
  const target=document.getElementById(setting.target);if(!target)continue;
  const label=document.createElement("label"),name=document.createElement("span");name.textContent=setting.label;
  const input=document.createElement(setting.options?"select":"input");
  if(setting.options){for(const option of setting.options){const node=document.createElement("option");node.value=option.value;node.textContent=option.label;input.append(node);}}
  else{input.type=setting.type==="boolean"?"checkbox":setting.type==="string"?"text":"number";if(input.type==="number")input.step=setting.type==="integer"?"1":"any";}
  for(const [field,attribute]of [["minimum","min"],["maximum","max"],["minLength","minlength"],["maxLength","maxlength"]]){if(setting[field]!==undefined)input.setAttribute(attribute,String(setting[field]));}
  if(setting.type==="boolean")input.checked=target.hasAttribute(setting.id);else input.value=target.getAttribute(setting.id)??String(setting.default);
  input.addEventListener("change",()=>{const url=new URL(location.href);const values=JSON.parse(url.searchParams.get("settings")||"{}");values[setting.target+"/"+setting.id]=setting.type==="boolean"?input.checked:setting.type==="string"?input.value:Number(input.value);url.searchParams.set("settings",JSON.stringify(values));location.assign(url.href);});
  label.append(name,input);tools.append(label);
 }
 const reset=document.createElement("button");reset.type="button";reset.textContent="Reset example";reset.addEventListener("click",()=>{const url=new URL(location.href);url.searchParams.delete("settings");location.assign(url.href);});tools.append(reset);document.body.prepend(tools);
}`;
    return new Map([[filename, new Blob([script], { type: "text/javascript" })]]);
}
export const VIEWER_CSS = `[data-ulvia-example-controls]{display:flex;flex-wrap:wrap;align-items:end;gap:12px;padding:12px;border-bottom:1px solid #ccc;font:14px/1.4 system-ui;background:#f5f5f5;color:#111}[data-ulvia-example-controls] label{display:grid;gap:4px}[data-ulvia-example-controls] input,[data-ulvia-example-controls] select,[data-ulvia-example-controls] button{font:inherit;max-width:100%;padding:6px}`;
