import { cp, mkdir, readFile, writeFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const vendor = new URL("extension/vendor/", root);
await mkdir(vendor, { recursive: true });
const files = [
  ["pdf-lib/dist/pdf-lib.esm.min.js", "pdf-lib.js"],
  ["pdf-lib/LICENSE.md", "LICENSE-pdf-lib"],
  ["fflate/esm/browser.js", "fflate.js"],
  ["fflate/LICENSE", "LICENSE-fflate"],
  ["pdfjs-dist/legacy/build/pdf.min.mjs", "pdf.mjs"],
  ["pdfjs-dist/legacy/build/pdf.worker.min.mjs", "pdf.worker.mjs"],
  ["pdfjs-dist/cmaps", "cmaps"],
  ["pdfjs-dist/LICENSE", "LICENSE-pdfjs"],
  ["docx-preview/dist/docx-preview.min.js", "docx-preview.js"],
  ["docx-preview/LICENSE", "LICENSE-docx-preview"],
  ["@pdf-lib/standard-fonts/LICENSE.md", "LICENSE-standard-fonts"],
  ["@pdf-lib/upng/LICENSE", "LICENSE-upng"],
  ["pako/LICENSE", "LICENSE-pako"],
  ["tslib/LICENSE.txt", "LICENSE-tslib"],
  ["tslib/CopyrightNotice.txt", "NOTICE-tslib"],
  ["core-util-is/LICENSE", "LICENSE-core-util-is"],
  ["immediate/LICENSE.txt", "LICENSE-immediate"],
  ["inherits/LICENSE", "LICENSE-inherits"],
  ["lie/license.md", "LICENSE-lie"],
  ["process-nextick-args/license.md", "LICENSE-process-nextick-args"],
  ["readable-stream/LICENSE", "LICENSE-readable-stream"],
  ["safe-buffer/LICENSE", "LICENSE-safe-buffer"],
  ["setimmediate/LICENSE.txt", "LICENSE-setimmediate"],
  ["string_decoder/LICENSE", "LICENSE-string_decoder"],
  ["util-deprecate/LICENSE", "LICENSE-util-deprecate"],
];
for (const [source, target] of files) {
  await cp(new URL(`node_modules/${source}`, root), new URL(target, vendor), { recursive: true });
}
// JSZip's bundled setImmediate polyfill accepts executable strings. Chrome's
// extension CSP disallows this path and JSZip only passes function callbacks.
const jszipSource = await readFile(new URL("node_modules/jszip/dist/jszip.min.js", root), "utf8");
const jszipSafe = jszipSource.replace('"function"!=typeof e&&(e=new Function(""+e));',
  'if(typeof e!=="function")throw new TypeError("Expected a function");');
if (jszipSource === jszipSafe) throw new Error("Review the JSZip callback guard after upgrading.");
await writeFile(new URL("jszip.js", vendor), jszipSafe);
const jszip = await readFile(new URL("node_modules/jszip/LICENSE.markdown", root), "utf8");
const isarray = await readFile(new URL("node_modules/isarray/README.md", root), "utf8");
await writeFile(new URL("LICENSE-jszip", vendor), jszip.split("GPL version 3")[0]);
await writeFile(new URL("LICENSE-isarray", vendor), isarray.slice(isarray.indexOf("Copyright (c)")));
console.log("Chrome extension ready in extension/");
