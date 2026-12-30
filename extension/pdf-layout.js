// Google Docs' Skia export positions each glyph independently. Reuse the
// original CID font and glyph coordinates so the rest of the page stays intact.
const number = "(-?(?:\\d+(?:\\.\\d*)?|\\.\\d+))";
const glyphPattern = `\\s+${number}\\s+${number}\\s+Td\\s+(<(?:[0-9A-Fa-f]{4})+>)\\s+Tj`;
const textPattern = `\\bBT\\s+(/[\\w.-]+)\\s+${number}\\s+Tf\\s+1\\s+0\\s+0\\s+-1\\s+${number}\\s+${number}\\s+Tm((?:${glyphPattern})+)\\s+ET\\b`;

function unicodeFont(dict, lib) {
  const { PDFName, PDFArray, decodePDFRawStream } = lib;
  const lookup = (object, key) => object?.lookup(PDFName.of(key));
  if (String(lookup(dict, "Encoding")) !== "/Identity-H") return;
  const cmap = lookup(dict, "ToUnicode");
  const metric = lookup(dict, "DescendantFonts")?.lookup(0);
  if (!cmap || !metric) return;

  const source = new TextDecoder("latin1").decode(decodePDFRawStream(cmap).decode());
  const unicode = new Map();
  for (const block of source.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const [, cid, code] of block[1].matchAll(/<([\da-f]{4})>\s*<([\da-f]{4})>/gi)) {
      unicode.set(parseInt(cid, 16), String.fromCharCode(parseInt(code, 16)));
    }
  }
  for (const block of source.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const [, from, to, code] of block[1].matchAll(/<([\da-f]{4})>\s*<([\da-f]{4})>\s*<([\da-f]{4})>/gi)) {
      const first = parseInt(from, 16);
      const last = parseInt(to, 16);
      for (let cid = first; cid <= last; cid += 1) unicode.set(cid, String.fromCharCode(parseInt(code, 16) + cid - first));
    }
  }
  const widths = new Map();
  const values = lookup(metric, "W");
  if (!(values instanceof PDFArray)) return;
  for (let index = 0; index < values.size();) {
    const from = values.lookup(index++).asNumber();
    const next = values.lookup(index++);
    if (next instanceof PDFArray) {
      for (let offset = 0; offset < next.size(); offset += 1) widths.set(from + offset, next.lookup(offset).asNumber());
    } else {
      const width = values.lookup(index++).asNumber();
      for (let cid = from; cid <= next.asNumber(); cid += 1) widths.set(cid, width);
    }
  }
  const defaultWidth = lookup(metric, "DW")?.asNumber() ?? 1000;
  return {
    unicode,
    cids: new Map([...unicode].map(([cid, char]) => [char, cid])),
    width: (cid) => widths.get(cid) ?? defaultWidth,
  };
}

function textGroups(source, fonts, stream) {
  const groups = [];
  for (const match of source.matchAll(new RegExp(textPattern, "gd"))) {
    const [, fontName, rawSize, rawX, rawY, body] = match;
    const font = fonts.get(fontName);
    const size = Number(rawSize);
    if (!font || size <= 0) continue;
    const [origin] = match.indices[3];
    const [bodyOffset] = match.indices[5];
    let x = Number(rawX);
    let y = Number(rawY);
    const glyphs = [];
    for (const glyph of body.matchAll(new RegExp(glyphPattern, "g"))) {
      const [, dx, dy, code] = glyph;
      x += Number(dx);
      y -= Number(dy);
      const start = bodyOffset + glyph.index + glyph[0].indexOf(code);
      const run = { start, end: bodyOffset + glyph.index + glyph[0].length, x, codes: code.slice(1, -1).match(/.{4}/g), width: 0 };
      for (const [index, hex] of run.codes.entries()) {
        const cid = parseInt(hex, 16);
        const width = font.width(cid) * size / 1000;
        glyphs.push({ x: x + run.width, y, char: font.unicode.get(cid), run, index, width });
        run.width += width;
      }
    }
    const first = glyphs[0];
    const previous = groups.at(-1);
    const last = previous?.glyphs.at(-1);
    if (glyphs.some((glyph, index) => glyph.char?.length !== 1 || Math.abs(glyph.y - first.y) > 0.01 ||
      (index > 0 && glyph.x < glyphs[index - 1].x))) continue;

    const end = match.index + match[0].length;
    const gap = last ? first.x - (last.x + last.width) : 0;
    if (previous && previous.font === font && previous.size === size && Math.abs(last.y - first.y) < 0.01 &&
        Math.abs(gap) < size * 0.3 && !source.slice(previous.end, match.index).trim()) {
      previous.glyphs.push(...glyphs);
      previous.end = end;
      previous.origins.push({ origin, rawX });
    } else {
      groups.push({ stream, font, size, glyphs, start: match.index, end, origins: [{ origin, rawX }] });
    }
  }
  for (const group of groups) group.text = group.glyphs.map(({ char }) => char).join("");
  if (stream.pageWidth) measureLines(stream, groups);
  return groups;
}

function measureLines({ source, pageWidth }, groups) {
  // Skia may put several baselines in one block or split a baseline across
  // blocks. Compare all visible runs in page coordinates before expanding.
  if (!/^1 0 0 -1 0 [\d.]+ cm\s+q\b/.test(source)) return;
  if (/\b(?:Do|W|sh)\b/.test(source)) return;
  const transform = new RegExp(`^${number} 0 0 ${number} ${number} ${number} cm\\s`);
  const spans = [];
  let objects = 0;
  for (const section of source.matchAll(/\bq\s+([\s\S]*?)\bQ\b/g)) {
    const body = section[1];
    if (!/\bBT\b/.test(body)) {
      // Allow the page background and horizontal section dividers only.
      if (/\b(?:re|f|S|m|l|c)\b/.test(body) &&
          !/\b0 0 [\d.]+ [\d.]+ re\s+f\s*$/.test(body) &&
          !/([\d.]+) m\s+[\d.]+ \1 l\s+S\s*$/.test(body)) return;
      continue;
    }
    const matrix = body.match(transform);
    if (!matrix || /\b(?:q|cm|W|Do|re|S|f)\b/.test(body.slice(matrix[0].length))) return;
    const [, scale, sy, x, y] = matrix.map(Number);
    if (scale <= 0 || scale !== sy) return;
    for (const group of groups) {
      if (group.start < section.index || group.end > section.index + section[0].length) continue;
      objects += group.origins.length;
      const first = group.glyphs[0];
      const last = group.glyphs[group.text.trimEnd().length - 1];
      if (!last) continue;
      spans.push({ group, section: section.index, x, scale, left: x + first.x * scale,
        right: x + (last.x + last.width) * scale,
        baseline: y + first.y * scale, size: group.size * scale });
    }
  }
  // Ignore Skia's zero-width list marker. Unknown text could occupy the gap.
  const visible = source.replace(/BT\s+\/Span<<\/ActualText <FEFF200B> >> BDC[\s\S]*?EMC\s+ET/g, "");
  if (objects !== (visible.match(/\bBT\b/g)?.length ?? 0)) return;
  for (const span of spans) {
    if (span.x <= 0 || span.x >= pageWidth / 4) continue;
    const limit = pageWidth - span.x;
    if (span.right >= limit) continue;
    const following = spans.filter(other => other !== span && other.right > span.right &&
      Math.abs(other.baseline - span.baseline) < Math.max(other.size, span.size) * 0.8)
      .sort((a, b) => a.left - b.left);
    // Move adjacent styled text together. A separate column or a date
    // aligned at the right margin must keep its original position.
    let right = span.right;
    const tail = [];
    for (const next of following) {
      const gap = next.left - right;
      if (next.section !== span.section || Math.abs(next.baseline - span.baseline) > 0.01 ||
          Math.abs(gap) > span.size * 0.3 || next.group.start < span.group.end) break;
      tail.push(next.group);
      right = next.right;
    }
    if (tail.length === following.length && right < limit) {
      span.group.tail = tail;
      span.group.spare = (limit - right) / span.scale;
    }
  }
}

function planEdit(group, edit) {
  if (!group || group.text.slice(edit.start, edit.start + edit.original.length) !== edit.original) return;
  const end = edit.start + edit.original.length;
  const first = group.glyphs[edit.start];
  const last = group.glyphs[end - 1];
  if (!first || !last) return;
  const cids = [...edit.replacement].map((char) => group.font.cids.get(char));
  if (cids.some((cid) => cid === undefined)) return;

  const width = cids.reduce((total, cid) => total + group.font.width(cid), 0) * group.size / 1000;
  const occupiedEnd = Math.min(last.x + last.width, group.glyphs[end]?.x ?? Infinity);
  const shift = Math.max(0, first.x + width - occupiedEnd);
  const lineEnd = group.text.trimEnd().length;
  if (shift > 0.03 && (end > lineEnd || shift > (group.spare ?? 0))) return;

  const encoded = cids.map((cid) => cid.toString(16).toUpperCase().padStart(4, "0")).join("");
  const patches = [];
  const patchEnd = shift > 0.03 ? lineEnd : end;
  for (let offset = edit.start; offset < patchEnd;) {
    const glyph = group.glyphs[offset];
    const { run, index } = glyph;
    const count = Math.min(run.codes.length - index, patchEnd - offset);
    const suffix = group.glyphs[Math.max(end, offset)];
    const parts = [];
    let position = run.x;
    const show = (codes, x) => {
      if (Math.abs(x - position) > 0.000001) parts.push(`${(x - position).toFixed(6)} 0 Td`);
      parts.push(`<${codes}> Tj`);
      position = x;
    };
    if (index) show(run.codes.slice(0, index).join(""), run.x);
    if (offset === edit.start) show(encoded, glyph.x);
    if (suffix?.run === run) show(run.codes.slice(suffix.index).join(""), suffix.x + shift);
    // The next original Td is relative to the start of this run.
    if (position !== run.x) parts.push(`${(run.x - position).toFixed(6)} 0 Td`);
    patches.push({ start: run.start, end: run.end, text: parts.join("\n") });
    offset += count;
  }
  if (shift > 0.03) {
    for (const next of group.tail) {
      for (const { origin, rawX } of next.origins) {
        patches.push({ start: origin, end: origin + rawX.length, text: (Number(rawX) + shift).toFixed(6) });
      }
    }
  }
  return { patches, moved: shift > 0.03 ? group.tail : [] };
}

export async function editablePdf(file) {
  const lib = await import("./vendor/pdf-lib.js");
  const { PDFArray, PDFDocument, PDFName, PDFRawStream, PDFRef, decodePDFRawStream } = lib;
  const original = await file.arrayBuffer();
  const load = () => PDFDocument.load(original, { updateMetadata: false });
  const pdf = await load();
  const unsupported = "This PDF's text layout cannot be edited in place. Upload its editable Word source to keep the original formatting.";
  if (!/Skia\/PDF/.test(pdf.getProducer() ?? "")) throw new Error(unsupported);

  const groups = [];
  for (const page of pdf.getPages()) {
    const fontDict = page.node.Resources()?.lookup(PDFName.of("Font"));
    if (!fontDict) continue;
    const fonts = new Map();
    for (const [name, ref] of fontDict.entries()) {
      try {
        const font = unicodeFont(pdf.context.lookup(ref), lib);
        if (font) fonts.set(String(name), font);
      } catch { /* A font that cannot be decoded is left intact. */ }
    }
    const contents = page.node.Contents();
    const references = contents instanceof PDFArray ? contents.asArray() : [page.node.get(PDFName.of("Contents"))];
    for (const ref of references) {
      const raw = pdf.context.lookup(ref);
      if (!(ref instanceof PDFRef) || !(raw instanceof PDFRawStream)) continue;
      let source;
      try {
        const bytes = decodePDFRawStream(raw).decode();
        // Keep the source byte-for-byte outside the edited text operators.
        if (bytes.some((byte) => byte > 127) || /\bBI\s/.test(new TextDecoder().decode(bytes))) continue;
        source = new TextDecoder().decode(bytes);
      } catch { continue; }
      const crop = page.getCropBox();
      const pageWidth = references.length === 1 && !page.getRotation().angle && crop.x === 0 && crop.width === page.getWidth()
        ? crop.width : undefined;
      groups.push(...textGroups(source, fonts, { ref, source, pageWidth }));
    }
  }
  const blocks = groups.map(({ text, spare }, id) => ({
    id, text, editable: text.trim().length >= 10, ...(spare && /[,—]/.test(text) ? { canExtend: true } : {}),
  }));
  if (!blocks.some(({ editable }) => editable)) throw new Error(unsupported);

  return {
    blocks,
    async apply(edits) {
      const changes = new Map();
      const applied = [];
      const usedBlocks = new Set();
      const usedSkills = new Set();
      for (const edit of edits) {
        const group = groups[edit.id];
        const skill = edit.skill?.normalize("NFKC").toLowerCase();
        if (!blocks[edit.id]?.editable || usedBlocks.has(group) || (skill && usedSkills.has(skill))) continue;
        const plan = planEdit(group, edit);
        if (!plan || plan.moved.some(next => usedBlocks.has(next))) continue;
        if (!changes.has(group.stream)) changes.set(group.stream, []);
        changes.get(group.stream).push(...plan.patches);
        applied.push(edit);
        usedBlocks.add(group);
        for (const next of plan.moved) usedBlocks.add(next);
        if (skill) usedSkills.add(skill);
      }
      if (!applied.length) return { applied };
      const draft = await load();
      for (const [{ ref, source }, patches] of changes) {
        let cursor = 0;
        const buffer = [];
        for (const patch of patches.sort((a, b) => a.start - b.start)) {
          buffer.push(source.slice(cursor, patch.start), patch.text);
          cursor = patch.end;
        }
        buffer.push(source.slice(cursor));
        draft.context.assign(ref, draft.context.flateStream(buffer.join("")));
      }
      return {
        applied,
        output: new Blob([await draft.save({ updateFieldAppearances: false })], { type: "application/pdf" }),
      };
    },
  };
}
