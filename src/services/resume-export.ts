import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import { PDFDocument, PDFName, PDFString, StandardFonts, rgb } from "pdf-lib";
import type { Profile } from "./resumes";
import { parseResumeForTemplate } from "./resume-template.ts";

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/\*(.+?)\*/g, "$1")
    .replace(/_(.+?)_/g, "$1")
    .replace(/`(.+?)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .trim();
}

function toWinAnsiSafe(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2192/g, "->")
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, " ");
}

export function markdownToPlainText(markdown: string): string {
  return markdown
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();
      if (trimmed.startsWith("# ")) return stripInlineMarkdown(trimmed.slice(2)).toUpperCase();
      if (trimmed.startsWith("## ")) return "\n" + stripInlineMarkdown(trimmed.slice(3)).toUpperCase();
      if (trimmed.startsWith("### ")) return stripInlineMarkdown(trimmed.slice(4));
      if (/^[-*•]\s+/.test(trimmed)) return "• " + stripInlineMarkdown(trimmed.replace(/^[-*•]\s+/, ""));
      return stripInlineMarkdown(trimmed);
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function parseBoldRuns(text: string, fontSize = 21): TextRun[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts
    .filter((p) => p.length > 0)
    .map((part) => {
      if (part.startsWith("**") && part.endsWith("**")) {
        return new TextRun({ text: part.slice(2, -2), bold: true, size: fontSize });
      }
      return new TextRun({ text: stripInlineMarkdown(part), size: fontSize });
    });
}

export async function exportResumeToDocx(markdown: string): Promise<Buffer> {
  const lines = markdown.split("\n");
  const children: Paragraph[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      children.push(new Paragraph({ text: "", spacing: { after: 60 } }));
      continue;
    }
    if (line.startsWith("# ")) {
      children.push(
        new Paragraph({
          text: stripInlineMarkdown(line.slice(2)),
          heading: HeadingLevel.TITLE,
          spacing: { after: 100 },
        }),
      );
      continue;
    }
    if (line.startsWith("## ")) {
      children.push(
        new Paragraph({
          text: stripInlineMarkdown(line.slice(3)),
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 180, after: 80 },
        }),
      );
      continue;
    }
    if (line.startsWith("### ")) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: stripInlineMarkdown(line.slice(4)), bold: true, size: 22 })],
          spacing: { before: 120, after: 40 },
        }),
      );
      continue;
    }
    if (/^[-*•]\s+/.test(line)) {
      const bulletText = line.replace(/^[-*•]\s+/, "");
      children.push(
        new Paragraph({
          children: parseBoldRuns(bulletText, 20),
          bullet: { level: 0 },
          spacing: { after: 40 },
        }),
      );
      continue;
    }
    children.push(
      new Paragraph({
        children: parseBoldRuns(line, 21),
        spacing: { after: 60 },
      }),
    );
  }

  const doc = new Document({
    sections: [{ properties: {}, children }],
  });
  return Buffer.from(await Packer.toBuffer(doc));
}

export async function exportResumeToPdf(markdown: string, profile?: Profile): Promise<Buffer> {
  const data = parseResumeForTemplate(markdown, profile);
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 612;
  const pageHeight = 792;
  const margin = 44;
  const contentWidth = pageWidth - margin * 2;

  const inkDark = rgb(0.18, 0.19, 0.21);
  const inkBody = rgb(0.32, 0.34, 0.38);
  const inkMuted = rgb(0.45, 0.47, 0.51);
  const ruleGray = rgb(0.84, 0.85, 0.87);
  const barBg = rgb(0.85, 0.86, 0.88);
  const barFill = rgb(0.26, 0.27, 0.29);
  const royalPurple = rgb(0.42, 0.13, 0.66); // #6B21A8
  const pageBg = rgb(0.97, 0.97, 0.97);

  let page = pdf.addPage([pageWidth, pageHeight]);
  const paintPageChrome = (p: typeof page) => {
    p.drawRectangle({ x: 0, y: 0, width: pageWidth, height: pageHeight, color: pageBg });
    p.drawRectangle({ x: 0, y: 0, width: pageWidth, height: 6, color: royalPurple });
  };
  paintPageChrome(page);
  let y = pageHeight - margin;

  const ensureSpace = (needed: number) => {
    if (y - needed < margin + 10) {
      page = pdf.addPage([pageWidth, pageHeight]);
      paintPageChrome(page);
      y = pageHeight - margin;
    }
  };

  const wrapLines = (text: string, font: typeof regular, size: number, maxW: number): string[] => {
    const safe = toWinAnsiSafe(text);
    const words = safe.split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const out: string[] = [];
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) > maxW && current) {
        out.push(current);
        current = word;
      } else {
        current = candidate;
      }
    }
    if (current) out.push(current);
    return out;
  };

  const drawWrapped = (
    text: string,
    x: number,
    maxW: number,
    opts: { font?: typeof regular; size?: number; lineHeight?: number; color?: ReturnType<typeof rgb> } = {},
  ) => {
    const font = opts.font ?? regular;
    const size = opts.size ?? 9.2;
    const lh = opts.lineHeight ?? 13;
    const color = opts.color ?? inkBody;
    for (const line of wrapLines(text, font, size, maxW)) {
      ensureSpace(lh);
      page.drawText(line, { x, y, size, font, color });
      y -= lh;
    }
  };

  const drawSectionHeader = (title: string) => {
    ensureSpace(32);
    y -= 6;
    page.drawLine({
      start: { x: margin, y },
      end: { x: pageWidth - margin, y },
      thickness: 0.75,
      color: ruleGray,
    });
    page.drawRectangle({ x: margin, y: y - 1, width: 30, height: 2.5, color: inkDark });
    y -= 20;
    page.drawText(toWinAnsiSafe(title.toUpperCase()), {
      x: margin,
      y,
      size: 13,
      font: bold,
      color: inkDark,
    });
    y -= 16;
  };

  // --- HEADER (Left: Name + Designation, Right: Contacts with clickable links) ---
  const headerTopY = y;
  const nameWords = toWinAnsiSafe(data.name.toUpperCase()).split(/\s+/).filter(Boolean);
  const nameLines = nameWords.length === 2 ? nameWords : wrapLines(data.name.toUpperCase(), bold, 21, 290);
  let leftY = headerTopY;
  for (const nl of nameLines) {
    page.drawText(nl, { x: margin, y: leftY, size: 21, font: bold, color: inkDark });
    leftY -= 23;
  }
  page.drawText(toWinAnsiSafe(data.designation.toUpperCase()), {
    x: margin,
    y: leftY - 2,
    size: 9.2,
    font: regular,
    color: inkMuted,
  });
  leftY -= 16;

  // Right column contacts
  const contactX = pageWidth - margin - 205;
  let rightY = headerTopY - 2;
  for (const item of data.contacts.slice(0, 6)) {
    const label = toWinAnsiSafe(item.text);
    const clipped = label.length > 36 ? label.slice(0, 34) + "…" : label;
    page.drawText(clipped, {
      x: contactX,
      y: rightY,
      size: 8.5,
      font: regular,
      color: item.url ? royalPurple : inkBody,
    });
    if (item.url) {
      const w = regular.widthOfTextAtSize(clipped, 8.5);
      const linkAnnot = pdf.context.obj({
        Type: "Annot",
        Subtype: "Link",
        Rect: [contactX, rightY - 2, contactX + w, rightY + 9],
        Border: [0, 0, 0],
        A: { Type: "Action", S: "URI", URI: PDFString.of(item.url) },
      });
      const existing = page.node.Annots();
      if (existing) existing.push(linkAnnot);
      else page.node.set(PDFName.of("Annots"), pdf.context.obj([linkAnnot]));
    }
    rightY -= 12.5;
  }

  y = Math.min(leftY, rightY) - 6;

  // --- ABOUT ME ---
  if (data.about) {
    drawSectionHeader("About Me");
    drawWrapped(data.about, margin, contentWidth, { size: 9, lineHeight: 13 });
    y -= 6;
  }

  // --- EXPERIENCE (Timeline: Dates on left, Role + Company + Bullets on right) ---
  if (data.experience.length) {
    drawSectionHeader("Experience");
    const dateColW = 96;
    const rightX = margin + dateColW + 10;
    const rightW = contentWidth - dateColW - 10;

    for (const exp of data.experience) {
      ensureSpace(44);
      const rowStartY = y;
      if (exp.dates) {
        for (const dl of wrapLines(exp.dates, bold, 8.5, dateColW)) {
          page.drawText(dl, { x: margin, y, size: 8.5, font: bold, color: inkMuted });
          y -= 12;
        }
      }
      y = rowStartY;
      page.drawText(toWinAnsiSafe(exp.role.toUpperCase()), {
        x: rightX,
        y,
        size: 9.5,
        font: bold,
        color: inkDark,
      });
      y -= 12.5;
      if (exp.company) {
        page.drawText(toWinAnsiSafe(exp.company), {
          x: rightX,
          y,
          size: 8.8,
          font: regular,
          color: inkMuted,
        });
        y -= 13;
      }
      for (const b of exp.bullets) {
        drawWrapped(`• ${b}`, rightX, rightW, { size: 8.7, lineHeight: 12.2 });
      }
      y -= 7;
    }
  }

  // --- PROJECTS (if present, same timeline style) ---
  if (data.projects.length) {
    drawSectionHeader("Projects");
    const dateColW = 96;
    const rightX = margin + dateColW + 10;
    const rightW = contentWidth - dateColW - 10;
    for (const proj of data.projects) {
      ensureSpace(34);
      const rowStartY = y;
      if (proj.dates) {
        page.drawText(toWinAnsiSafe(proj.dates), { x: margin, y: rowStartY, size: 8.5, font: bold, color: inkMuted });
      }
      page.drawText(toWinAnsiSafe(proj.role.toUpperCase()), { x: rightX, y, size: 9.3, font: bold, color: inkDark });
      y -= 12.5;
      for (const b of proj.bullets) {
        drawWrapped(`• ${b}`, rightX, rightW, { size: 8.7, lineHeight: 12.2 });
      }
      y -= 6;
    }
  }

  // --- EXPERTISE (Full-width row, categorized skills) ---
  if (data.skillGroups.length) {
    drawSectionHeader("Expertise");
    const catColW = 128;
    const itemsX = margin + catColW + 10;
    const itemsW = contentWidth - catColW - 10;

    for (const group of data.skillGroups) {
      ensureSpace(24);
      const rowY = y;
      for (const cl of wrapLines(group.category, bold, 8.6, catColW)) {
        page.drawText(cl, { x: margin, y, size: 8.6, font: bold, color: inkDark });
        y -= 11.5;
      }
      const catEndY = y;
      y = rowY;
      drawWrapped(group.items.join("  •  "), itemsX, itemsW, { size: 8.7, lineHeight: 12.5, color: inkBody });
      y = Math.min(catEndY, y) - 4;
    }
  }

  // --- EDUCATION (Separate row below Expertise, normal non-bold text) ---
  if (data.education.length) {
    drawSectionHeader("Education");
    const dateColW = 96;
    const rightX = margin + dateColW + 10;
    const rightW = contentWidth - dateColW - 10;

    for (const edu of data.education) {
      ensureSpace(28);
      const rowY = y;
      if (edu.dates) {
        page.drawText(toWinAnsiSafe(edu.dates), { x: margin, y: rowY, size: 8.6, font: regular, color: inkMuted });
      }
      drawWrapped(edu.degree, rightX, rightW, { font: regular, size: 9.2, lineHeight: 12.8, color: inkDark });
      if (edu.school) {
        drawWrapped(edu.school, rightX, rightW, { font: regular, size: 8.6, lineHeight: 12, color: inkMuted });
      }
      y -= 5;
    }
  }

  return Buffer.from(await pdf.save());
}
