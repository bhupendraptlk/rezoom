import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { zipSync } from "fflate";

const extension = new URL("../extension/", import.meta.url);
const dist = new URL("../dist/", import.meta.url);
const manifest = JSON.parse(await readFile(new URL("manifest.json", extension), "utf8"));
const app = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
if (manifest.version !== app.version) throw new Error("Package and manifest versions must match.");

const paths = [
  "manifest.json", "background.js", "job.js", "ollama.js", "providers.js", "pdf-export.js",
  "pdf-layout.js", "referral-panel.js", "referral.js", "resume.js", "store.js", "timing.js",
  "panel.html", "panel.css", "panel.js", "viewer.html", "viewer.css", "viewer.js",
  "guide.html", "guide.css", "guide.js",
  ...Object.values(manifest.icons),
  "vendor/pdf.mjs", "vendor/pdf.worker.mjs", "vendor/pdf-lib.js", "vendor/docx-preview.js",
  "vendor/fflate.js", "vendor/jszip.js", "vendor/cmaps/LICENSE",
];
for (const name of await readdir(new URL("vendor/", extension))) {
  if (/^(LICENSE|NOTICE)-[a-z0-9_-]+$/.test(name)) paths.push(`vendor/${name}`);
}
for (const name of await readdir(new URL("vendor/cmaps/", extension))) {
  if (/^[a-zA-Z0-9_-]+\.bcmap$/.test(name)) paths.push(`vendor/cmaps/${name}`);
}
for (const name of await readdir(new URL("guide-images/", extension))) {
  if (/^[a-z-]+\.png$/.test(name)) paths.push(`guide-images/${name}`);
}
const files = { LICENSE: await readFile(new URL("../LICENSE", import.meta.url)) };
for (const path of paths.sort()) files[path] = await readFile(new URL(path, extension));
await mkdir(dist, { recursive: true });
const name = `rezoom-${manifest.version}.zip`;
await writeFile(new URL(name, dist), zipSync(files, { mtime: new Date(2020, 0, 1) }));
console.log(`Created dist/${name}`);
