import fs from "fs";
import path from "path";
import type { Plugin } from "vite";

/**
 * Writes the front page (src/front) into index.html, and the gate that decides,
 * before anything is painted, who sees it.
 *
 * Why it lives in the page rather than in the app: a stranger used to wait for
 * the whole app (over a megabyte) to be shown a sign-in box. Now the page a
 * search engine or a slow phone receives already says what this is.
 *
 * Someone signed in, coming back from a sign-in page, following a link into the
 * app, or using the installed app goes straight in, and the app's files are
 * asked for right here so the extra step costs them nothing.
 */
export const STYLE_MARK = "<!-- front:style -->";
export const PAGE_MARK = "<!-- front:page -->";
const FONTS_END = "<!-- /fonts -->";

/** Runs as an inline script. Plain old JavaScript: nothing transpiles it. */
function gate(fonts: string[], files: string[], styles: string[]) {
  return `(function(){
var d=document,r=d.documentElement,q=location.search,h=location.hash,signedIn=false,asked=false,p=null;
try{for(var i=0;i<localStorage.length;i++)if(/^sb-.+-auth-token$/.test(localStorage.key(i)))signedIn=true}catch(e){}
try{asked=sessionStorage.getItem("cc-front")==="1";sessionStorage.removeItem("cc-front")}catch(e){}
var inApp=signedIn||!!window.BookwormNative||window.top!==window||/^#(\\/.|.*=)/.test(h)||/[?&](code|error|reset|state|token_hash)=/.test(q)||matchMedia("(display-mode: standalone)").matches;
function link(rel,href,x,as){var l=d.createElement("link");l.rel=rel;if(as)l.as=as;if(x)l.crossOrigin="";l.href=href;d.head.appendChild(l);return l}
window.__ccFonts=function(){return p||(p=Promise.all(${JSON.stringify(fonts)}.map(function(u){return new Promise(function(ok){var l=link("stylesheet",u);l.onload=l.onerror=ok})})))};
var warm=false;window.__ccWarm=function(){if(warm)return;warm=true;
${JSON.stringify(styles)}.forEach(function(u){link("preload",u,true,"style")});
${JSON.stringify(files)}.forEach(function(u){link("modulepreload",u,true)})};
if(!inApp||asked)return;
r.classList.remove("front");
link("preconnect","https://fonts.gstatic.com",true);window.__ccFonts();window.__ccWarm();
})();`;
}

export function frontDoor(): Plugin {
  let root = process.cwd();
  const read = (f: string) => fs.readFileSync(path.join(root, "src/front", f), "utf8");
  return {
    name: "front-door",
    configResolved(config) { root = config.root; },
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        for (const m of [STYLE_MARK, PAGE_MARK, FONTS_END]) if (!html.includes(m)) throw new Error(`front-door: index.html has lost its ${m} marker.`);

        // The font links scripts/fontLinks.ts wrote: held back for strangers.
        const fonts: string[] = [];
        html = html.replace(/<link rel="stylesheet" href="(https:\/\/fonts\.googleapis\.com[^"]+)" ?\/?>\s*/g, (_all, u: string) => {
          fonts.push(u.replace(/&amp;/g, "&"));
          return "";
        });

        // Everything the app needs to start, from the finished build.
        const files = new Set<string>(), styles = new Set<string>();
        const chunks = Object.values(ctx.bundle ?? {}).filter((c) => c.type === "chunk");
        const visit = (name: string) => {
          if (files.has(name)) return;
          const c = chunks.find((x) => x.fileName === name);
          if (!c) return;
          files.add(name);
          (c as unknown as { viteMetadata?: { importedCss?: Set<string> } }).viteMetadata?.importedCss?.forEach((s) => styles.add(s));
          c.imports.forEach(visit);
        };
        const app = chunks.find((c) => c.moduleIds.some((id) => id.endsWith("/src/main.tsx")));
        if (ctx.bundle && !app) throw new Error("front-door: the app's own chunk (src/main.tsx) is not in the build.");
        if (app) visit(app.fileName);

        const here = (l: Set<string>) => [...l].map((f) => `./${f}`);
        const css = read("front.css").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ").trim();
        return html
          .replace(STYLE_MARK, () => `<link rel="preload" href="./fonts/bricolage-800.woff2" as="font" type="font/woff2" crossorigin /><style>${css}</style><noscript><style>.fd-stage form, .fd-tries { display: none !important; }</style></noscript>`)
          .replace(FONTS_END, () => `<script>${gate(fonts, here(files), here(styles))}</script>`)
          .replace(PAGE_MARK, () => read("front.html").replace("<!-- worm -->", () => read("worm.svg")));
      },
    },
  };
}
