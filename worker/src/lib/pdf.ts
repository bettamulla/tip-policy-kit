/**
 * Minimal dependency-free PDF writer for policy documents.
 *
 * Output is pure ASCII (non-ASCII characters are transliterated), so byte
 * offsets in the xref table equal string indices. Supports Helvetica and
 * Helvetica-Bold, word wrapping and automatic page breaks. No images, tables
 * or embedded fonts: the aim is a correct, printable text document.
 */

const PAGE_WIDTH = 595.28; // A4 points
const PAGE_HEIGHT = 841.89;
const MARGIN = 56;
const LEADING = 15;
const MAX_LINES_PER_PAGE = Math.floor((PAGE_HEIGHT - MARGIN * 2) / LEADING);
const BODY_SIZE = 11;
const BODY_MAX_CHARS = 88;

const ASCII_MAP: Record<string, string> = {
  "£": "GBP ",
  "’": "'",
  "‘": "'",
  "“": '"',
  "”": '"',
  "–": "-",
  "—": "-",
  "…": "...",
  "é": "e",
  "•": "-",
};

export function toAscii(input: string): string {
  return Array.from(input)
    .map((char) => {
      if (char.charCodeAt(0) < 128) return char;
      return ASCII_MAP[char] ?? "?";
    })
    .join("");
}

function escapePdfText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

interface PdfLine {
  text: string;
  heading: boolean;
  headingLevel: number;
}

function stripMarkdownInline(value: string): string {
  return value.replace(/\*\*(.+?)\*\*/g, "$1").replace(/\*(.+?)\*/g, "$1").replace(/`(.+?)`/g, "$1");
}

function wrap(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [""];
}

export function markdownToLines(markdown: string): PdfLine[] {
  const lines: PdfLine[] = [];
  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = stripMarkdownInline(rawLine.trimEnd());
    const headingMatch = /^(#{1,3})\s+(.*)$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const text = toAscii(headingMatch[2]!.trim());
      const maxChars = level === 1 ? 60 : level === 2 ? 72 : 80;
      for (const wrapped of wrap(text, maxChars)) {
        lines.push({ text: wrapped, heading: true, headingLevel: level });
      }
      continue;
    }
    if (line.trim() === "") {
      lines.push({ text: "", heading: false, headingLevel: 0 });
      continue;
    }
    for (const wrapped of wrap(toAscii(line), BODY_MAX_CHARS)) {
      lines.push({ text: wrapped, heading: false, headingLevel: 0 });
    }
  }
  return lines;
}

function paginate(lines: PdfLine[]): PdfLine[][] {
  const pages: PdfLine[][] = [];
  for (let index = 0; index < lines.length; index += MAX_LINES_PER_PAGE) {
    pages.push(lines.slice(index, index + MAX_LINES_PER_PAGE));
  }
  return pages.length > 0 ? pages : [[]];
}

function contentStream(lines: PdfLine[]): string {
  const parts: string[] = ["BT", `${LEADING} TL`, `${MARGIN} ${PAGE_HEIGHT - MARGIN - BODY_SIZE} Td`, "/F1 11 Tf"];
  for (const line of lines) {
    if (line.heading) {
      const size = line.headingLevel === 1 ? 17 : line.headingLevel === 2 ? 13 : 12;
      parts.push(`/F2 ${size} Tf`);
      parts.push(`(${escapePdfText(line.text)}) Tj`);
      parts.push("/F1 11 Tf");
    } else {
      parts.push(`(${escapePdfText(line.text)}) Tj`);
    }
    parts.push("T*");
  }
  parts.push("ET");
  return parts.join("\n");
}

export function renderPdf(markdown: string, title: string): string {
  const pages = paginate(markdownToLines(markdown));

  // Object numbers: 1 catalog, 2 pages, 3-4 fonts, 5 info, then page/content pairs.
  const pageIds = pages.map((_, index) => 7 + index * 2);
  const objects: string[] = [];
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  objects[5] = `<< /Title (${escapePdfText(toAscii(title))}) /Producer (Vailmoot: fair tip consultations) >>`;

  pages.forEach((lines, index) => {
    const pageId = pageIds[index]!;
    const contentId = pageId + 1;
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`;
    const stream = contentStream(lines);
    objects[contentId] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });

  const header = "%PDF-1.4\n";
  let body = "";
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = header.length + body.length;
    body += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }

  const xrefOffset = header.length + body.length;
  const maxId = objects.length - 1;
  let xref = `xref\n0 ${maxId + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= maxId; id += 1) {
    xref += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${maxId + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return header + body + xref + trailer;
}
