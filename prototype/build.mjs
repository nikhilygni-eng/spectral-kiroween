// Builds the prototype into ONE self-contained HTML file (dist/index.html).
// Usage: bun build.mjs   (requires bun; React resolved from node_modules)
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
// Where the standalone copy of the preview lives (the owner's private artifact page). Shown only
// when the app runs embedded in another app's viewer, as a way out if file pickers are blocked there.
// Override with SPECTRAL_STANDALONE_URL ("" to disable).
const STANDALONE_DEFAULT = ""; // judge release: no private preview link

const out = await Bun.build({ entrypoints: ["./src/main.tsx"], minify: true, target: "browser", define: { "process.env.NODE_ENV": '"production"', __STANDALONE_URL__: JSON.stringify(process.env.SPECTRAL_STANDALONE_URL ?? STANDALONE_DEFAULT) } });
if (!out.success) { console.error(out.logs); process.exit(1); }
const js = await out.outputs[0].text();
// V7: fonts are self-hosted and embedded, so the page renders the same offline, inside sandboxed viewers
// and under a strict CSP. Licences: fonts/*-OFL.txt; sources and hashes: fonts/SOURCES.md.
// Instrument Sans and Nothing You Could Do are subsets (their OFL notices declare no Reserved Font Name).
// IBM Plex Mono declares the Reserved Font Name "Plex", so it ships as IBM's unmodified upstream WOFF2.
const FONTS = [["Instrument Sans", 400, "InstrumentSans-Regular.woff"], ["Instrument Sans", 700, "InstrumentSans-Bold.woff"],
  ["IBM Plex Mono", 400, "IBMPlexMono-Regular.woff2"], ["IBM Plex Mono", 700, "IBMPlexMono-Bold.woff2"], ["Nothing You Could Do", 400, "NothingYouCouldDo-Regular.woff"]];
const faces = FONTS.map(([fam, w, f]) => {
  const fmt = f.endsWith(".woff2") ? "woff2" : "woff";
  return `@font-face{font-family:"${fam}";font-style:normal;font-weight:${w === 400 ? "400 500" : "600 800"};font-display:swap;src:url(data:font/${fmt};base64,${readFileSync(`./fonts/${f}`).toString("base64")}) format("${fmt}")}`;
}).join("\n");
const css = faces + "\n" + readFileSync("./src/styles.css", "utf8");
const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Spectral: bring your circuits to life</title><meta name="description" content="Turn a hand-drawn circuit into an editable schematic, explore its signals, and verify your answers with SPICE.">
<meta name="theme-color" content="#09090B">
<style>${css}</style></head>
<body><div id="root"></div><script>${js.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
mkdirSync("./dist", { recursive: true });
writeFileSync("./dist/index.html", html);
console.log(`dist/index.html ${(html.length / 1024).toFixed(1)} KB`);
