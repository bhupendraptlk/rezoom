import { editablePdf } from "./pdf-layout.js";
import { exportPdf } from "./pdf-export.js";

const WORD = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const STRICT_WORD = "http://purl.oclc.org/ooxml/wordprocessingml/main";
const XML = "http://www.w3.org/XML/1998/namespace";
const MAIN = "word/document.xml";
const MAX_TEXT = 18_000;
export const FORMATS = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
  txt: "text/plain",
};

function parseXml(bytes) {
  const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (/<!DOCTYPE/i.test(source)) throw new Error("This Word document contains an unsupported XML declaration.");
  const doc = new DOMParser().parseFromString(source, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("This Word document is damaged.");
  return doc;
}

function wordParagraphs(doc, editable) {
  const ns = doc.documentElement.namespaceURI;
  if (![WORD, STRICT_WORD].includes(ns)) throw new Error("This is not a readable Word document.");
  const elements = (node, name) => [...node.getElementsByTagNameNS(ns, name)];
  return elements(doc, "p").map((paragraph) => {
    const segments = [];
    let text = "";
    for (const child of elements(paragraph, "*")) {
      let ancestor = child.parentElement;
      while (ancestor && ancestor !== paragraph && !(ancestor.namespaceURI === ns && ancestor.localName === "p")) {
        ancestor = ancestor.parentElement;
      }
      if (ancestor !== paragraph) continue;
      if (child.localName === "tab" || child.localName === "br" || child.localName === "cr") {
        text += " ";
      }
      if (child.localName !== "t") continue;
      const content = child.textContent;
      const run = child.parentElement;
      if (editable && run?.parentElement === paragraph && run.localName === "r" &&
          [...run.children].every((element) => element.namespaceURI === ns && ["rPr", "t"].includes(element.localName))) {
        segments.push({
          start: text.length, end: text.length + content.length, node: child,
          style: elements(run, "rPr")[0]?.outerHTML || "",
        });
      }
      text += content;
    }
    const properties = [...paragraph.children].find((child) => child.localName === "pPr");
    const style = properties && elements(properties, "pStyle")[0]?.getAttributeNS(ns, "val");
    const field = elements(paragraph, "fldChar").length || elements(paragraph, "instrText").length;
    const heading = /^(heading|title|subtitle)/i.test(style || "") || (properties && elements(properties, "outlineLvl").length);
    return { text, segments: heading || field ? [] : segments };
  });
}

async function openWord(file) {
  const { unzipSync } = await import("./vendor/fflate.js");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let size = 0;
  const parts = unzipSync(bytes, { filter(entry) {
    size += entry.originalSize;
    if (size > 35 * 1024 * 1024) throw new Error("The Word document expands beyond 35 MB.");
    return true;
  } });
  if (!parts[MAIN] || !parts["[Content_Types].xml"]) throw new Error("Choose an editable .docx file.");
  if (Object.keys(parts).some((name) => name.endsWith("vbaProject.bin"))) {
    throw new Error("Save this Word document as a .docx without macros, then upload it.");
  }
  const doc = parseXml(parts[MAIN]);
  const paragraphs = wordParagraphs(doc, true);
  for (const [path, content] of Object.entries(parts)) {
    if (/^word\/(header|footer)\d+\.xml$/.test(path)) {
      paragraphs.push(...wordParagraphs(parseXml(content), false));
    }
  }
  return { parts, doc, paragraphs };
}

export async function openPdf(file) {
  const pdfjs = await import("./vendor/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL("vendor/pdf.worker.mjs");
  return pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: chrome.runtime.getURL("vendor/cmaps/"),
    cMapPacked: true,
    useSystemFonts: true,
    isEvalSupported: false,
    useWasm: false,
  });
}

export async function extractPdf(file) {
  return (await readPdf(file)).text;
}

async function readPdf(file) {
  const task = await openPdf(file);
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 25) throw new Error("Use a resume with 25 pages or fewer.");
    const pages = [];
    let pageSize;
    for (let index = 1; index <= pdf.numPages; index += 1) {
      const page = await pdf.getPage(index);
      if (index === 1) {
        const { width, height } = page.getViewport({ scale: 1 });
        pageSize = { width, height };
      }
      const content = await page.getTextContent();
      pages.push(content.items.filter((item) => "str" in item)
        .map((item) => item.str + (item.hasEOL ? "\n" : " ")).join(""));
    }
    return { text: pages.join("\n\n"), pageCount: pdf.numPages, pageSize };
  } finally {
    await task.destroy();
  }
}

export async function inspectResume(file) {
  const format = file.name.split(".").pop()?.toLowerCase();
  if (!Object.hasOwn(FORMATS, format)) throw new Error("Choose a .docx, .pdf, or .txt file.");
  if (!file.size || file.size > 10 * 1024 * 1024) throw new Error("Choose a nonempty resume of 10 MB or less.");
  let text;
  let layout;
  if (format === "docx") {
    const word = await openWord(file);
    text = word.paragraphs.map(({ text }) => text).join("\n");
  } else if (format === "pdf") {
    const pdf = await readPdf(file);
    text = pdf.text;
    layout = { pageCount: pdf.pageCount, pageSize: pdf.pageSize };
  } else {
    text = await readText(file);
  }
  if (!text.trim()) {
    throw new Error("There is no selectable text in this resume. For scanned PDFs, upload a Word or text copy.");
  }
  if (text.length > MAX_TEXT) throw new Error("This resume exceeds the 18,000-character text limit.");
  return { file, format, text, ...layout, revision: crypto.randomUUID() };
}

async function readText(file) {
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
    if (text.includes("\0")) throw new Error("Binary content");
    return text;
  } catch {
    throw new Error("Save this plain-text resume as UTF-8, then upload it again.");
  }
}

export async function editableResume(resume, pageCount = resume.pageCount) {
  if (resume.format === "docx") {
    const word = await openWord(resume.file);
    const paragraphs = word.paragraphs;
    return {
      blocks: paragraphs.map(({ text, segments }, id) => ({ id, text, editable: Boolean(segments.length) })),
      async apply(edits) {
        const applied = edits.filter((edit) => patchWord(paragraphs[edit.id], edit));
        if (!applied.length) return { applied };
        const { zipSync } = await import("./vendor/fflate.js");
        word.parts[MAIN] = new TextEncoder().encode(new XMLSerializer().serializeToString(word.doc));
        const body = wordParagraphs(word.doc, false).map(({ text }) => text).join("\n");
        const extra = paragraphs.slice(word.doc.getElementsByTagNameNS(word.doc.documentElement.namespaceURI, "p").length);
        const text = [body, ...extra.map((block) => block.text)].join("\n");
        return { applied, text, output: new Blob([zipSync(word.parts)], { type: FORMATS.docx }) };
      },
    };
  }
  const reflow = resume.format === "pdf" && pageCount !== resume.pageCount;
  if (resume.format === "pdf" && !reflow) return editablePdf(resume.file);
  const text = reflow ? resume.text : await readText(resume.file);
  const lines = text.split(/(\r\n|\n|\r)/);
  return {
    blocks: lines.filter((_, index) => index % 2 === 0)
      .map((line, id) => ({ id, text: line, editable: Boolean(line.trim()) })),
    apply(edits) {
      const output = [...lines];
      for (const { id, start, original, replacement } of edits) {
        const line = output[id * 2];
        output[id * 2] = line.slice(0, start) + replacement + line.slice(start + original.length);
      }
      const text = output.join("");
      if (reflow) {
        return exportPdf(text, { pageCount, ...resume.pageSize })
          .then(pdf => ({ applied: edits, text, output: pdf }));
      }
      return { applied: edits, text, output: new Blob(output, { type: FORMATS.txt }) };
    },
  };
}

function patchWord(paragraph, edit) {
  const end = edit.start + edit.original.length;
  const segments = paragraph.segments.filter((part) => part.end > edit.start && part.start < end);
  const first = segments[0];
  const last = segments.at(-1);
  if (!first || first.start > edit.start || last.end < end || segments.some((part, index) =>
    part.style !== first.style || (index > 0 && !adjacent(segments[index - 1], part)))) return false;

  function change(node, text) {
    node.textContent = text;
    if (/^\s|\s$/.test(text)) node.setAttributeNS(XML, "xml:space", "preserve");
  }
  const prefix = first.node.textContent.slice(0, edit.start - first.start);
  const suffix = last.node.textContent.slice(end - last.start);
  if (first === last) {
    change(first.node, prefix + edit.replacement + suffix);
  } else {
    change(first.node, prefix + edit.replacement);
    for (const segment of segments.slice(1, -1)) change(segment.node, "");
    change(last.node, suffix);
  }
  return true;
}

function adjacent(previous, next) {
  if (previous.end !== next.start) return false;
  const previousRun = previous.node.parentElement;
  const nextRun = next.node.parentElement;
  return previousRun === nextRun ? previous.node.nextElementSibling === next.node
    : previousRun.nextElementSibling === nextRun;
}
