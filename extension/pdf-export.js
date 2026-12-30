export const MAX_PDF_PAGES = 3;

export async function exportPdf(text, { pageCount, width = 612, height = 792 } = {}) {
  if (pageCount !== undefined && (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > MAX_PDF_PAGES)) {
    throw new Error(`Choose between 1 and ${MAX_PDF_PAGES} PDF pages.`);
  }
  const { PDFDocument, StandardFonts, rgb } = await import("./vendor/pdf-lib.js");
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const margin = Math.min(48, width * 0.08, height * 0.08);
  const usable = width - margin * 2;
  const capacity = height - margin * 2;
  const source = text.replace(/^\uFEFF/, "").trim().split(/\r\n|\r|\n/);

  function layout(scale) {
    const rows = [];
    for (const [index, line] of source.entries()) {
      if (!line.trim()) {
        if (!pageCount) rows.push({ height: 7 });
        continue;
      }
      const heading = index === 0 || (line.length < 45 && /[A-Z]/.test(line) && line === line.toUpperCase());
      const font = heading ? bold : regular;
      const size = (index === 0 ? 18 : heading ? 12 : 10.5) * scale;
      const lineHeight = size + 4 * scale;
      const lines = wrap(line.trim(), usable, value => font.widthOfTextAtSize(value, size));
      for (const item of lines) rows.push({ item, font, size, height: lineHeight, heading });
    }
    return rows;
  }

  let pages;
  try {
    for (const scale of pageCount ? [1, 0.95, 0.9] : [1]) {
      pages = paginate(layout(scale), capacity, pageCount);
      if (pages) break;
    }
  } catch {
    throw new Error("PDF export cannot encode some characters in this resume. Choose another format or keep the original PDF layout.");
  }
  if (!pages) throw new Error("The resume cannot fit the selected page count at a readable size. Choose another page count.");
  if (!pages.length) throw new Error("There is no resume text to export.");
  for (const rows of pages) {
    const page = pdf.addPage([width, height]);
    let y = height - margin;
    for (const { item, font, size, height: lineHeight } of rows) {
      if (item) page.drawText(item, { x: margin, y: y - size, size, font, color: rgb(0.11, 0.15, 0.23) });
      y -= lineHeight;
    }
  }
  return new Blob([await pdf.save()], { type: "application/pdf" });
}

function paginate(rows, capacity, pageCount) {
  const pages = [];
  let used = 0;
  for (const row of rows) {
    const required = row.height * (row.heading ? 2 : 1);
    if (!row.item && used + row.height > capacity) continue;
    if (!pages.length || used + required > capacity) {
      pages.push([]);
      used = 0;
    }
    pages.at(-1).push(row);
    used += row.height;
  }
  if (!pageCount) return pages;
  if (pages.length > pageCount || rows.length < pageCount) return;
  // Split the longest pages at line boundaries, keeping headings with their text.
  while (pages.length < pageCount) {
    let longest;
    let split;
    for (const page of pages) {
      if (longest && page.length <= longest.length) continue;
      const breaks = page.map((row, i) => i + 1).filter(i => i < page.length && !page[i - 1].heading);
      if (!breaks.length) continue;
      longest = page;
      split = breaks.reduce((best, i) => Math.abs(i - page.length / 2) < Math.abs(best - page.length / 2) ? i : best);
    }
    if (!longest) return;
    pages.splice(pages.indexOf(longest) + 1, 0, longest.splice(split));
  }
  return pages;
}

export function wrap(line, limit, measure) {
  const lines = [];
  let current = "";
  for (const word of line.split(/\s+/)) {
    const next = current ? current + " " + word : word;
    if (measure(next) <= limit) {
      current = next;
      continue;
    }
    if (current) lines.push(current);
    current = "";
    for (const character of word) {
      if (current && measure(current + character) > limit) {
        lines.push(current);
        current = "";
      }
      current += character;
    }
  }
  if (current) lines.push(current);
  return lines;
}
