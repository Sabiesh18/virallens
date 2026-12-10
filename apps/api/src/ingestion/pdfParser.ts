import type { ParsedBlock, ParsedDocument } from './types.js';

interface RawSpan {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
}

interface LineCell {
  xStart: number;
  xEnd: number;
  text: string;
}

interface VisualLine {
  y: number;
  fontSize: number;
  cells: LineCell[];
  fullText: string;
}

function median(values: number[]): number {
  if (values.length === 0) return 10;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}

function buildVisualLines(spans: RawSpan[]): VisualLine[] {
  if (spans.length === 0) return [];

  // Sort top-to-bottom (descending PDF y), then left-to-right (ascending x)
  const sorted = [...spans].sort((a, b) => {
    if (Math.abs(b.y - a.y) > 3.5) return b.y - a.y;
    return a.x - b.x;
  });

  const rows: RawSpan[][] = [];
  for (const span of sorted) {
    const lastRow = rows[rows.length - 1];
    if (!lastRow) {
      rows.push([span]);
      continue;
    }
    const rowY = lastRow[0]!.y;
    const tol = Math.max(3.5, Math.min(lastRow[0]!.fontSize, span.fontSize) * 0.45);
    if (Math.abs(span.y - rowY) <= tol) {
      lastRow.push(span);
    } else {
      rows.push([span]);
    }
  }

  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    const avgFont = median(row.map((r) => r.fontSize));
    const colGapThreshold = Math.max(12, avgFont * 1.35);

    const cells: LineCell[] = [];
    for (const span of row) {
      const cleaned = span.text.replace(/\s+/g, ' ');
      if (!cleaned.trim()) continue;

      const prev = cells[cells.length - 1];
      if (!prev) {
        cells.push({
          xStart: span.x,
          xEnd: span.x + Math.max(span.width, cleaned.length * avgFont * 0.45),
          text: cleaned.trim(),
        });
        continue;
      }

      const gap = span.x - prev.xEnd;
      if (gap >= colGapThreshold) {
        cells.push({
          xStart: span.x,
          xEnd: span.x + Math.max(span.width, cleaned.length * avgFont * 0.45),
          text: cleaned.trim(),
        });
      } else {
        const needsSpace = gap > 1.5 && !prev.text.endsWith(' ') && !cleaned.startsWith(' ');
        prev.text = `${prev.text}${needsSpace ? ' ' : ''}${cleaned.trim()}`;
        prev.xEnd = Math.max(prev.xEnd, span.x + Math.max(span.width, cleaned.length * avgFont * 0.45));
      }
    }

    return {
      y: row[0]!.y,
      fontSize: avgFont,
      cells,
      fullText: cells.map((c) => c.text).join(' ').trim(),
    };
  }).filter((line) => line.fullText.length > 0);
}

function clusterColumnAnchors(lines: VisualLine[]): number[] {
  const xStarts = lines.flatMap((l) => l.cells.map((c) => c.xStart)).sort((a, b) => a - b);
  if (xStarts.length === 0) return [];

  const clusters: number[][] = [];
  for (const x of xStarts) {
    const last = clusters[clusters.length - 1];
    if (!last) {
      clusters.push([x]);
    } else {
      const mean = last.reduce((s, v) => s + v, 0) / last.length;
      if (Math.abs(x - mean) <= 22) {
        last.push(x);
      } else {
        clusters.push([x]);
      }
    }
  }
  return clusters.map((c) => c.reduce((s, v) => s + v, 0) / c.length);
}

function linesLookLikeTable(lines: VisualLine[]): boolean {
  if (lines.length < 2) return false;
  const multiCellCount = lines.filter((l) => l.cells.length >= 2).length;
  if (multiCellCount < 2) return false;

  const anchors = clusterColumnAnchors(lines);
  if (anchors.length < 2 || anchors.length > 14) return false;

  // Check that column x-starts align consistently across rows
  let alignedCells = 0;
  let totalCells = 0;
  for (const line of lines) {
    for (const cell of line.cells) {
      totalCells++;
      const nearestDist = Math.min(...anchors.map((a) => Math.abs(cell.xStart - a)));
      if (nearestDist <= 22) alignedCells++;
    }
  }
  return totalCells > 0 && alignedCells / totalCells >= 0.75;
}

function formatLinesAsMarkdownTable(lines: VisualLine[]): string {
  const anchors = clusterColumnAnchors(lines);
  const colCount = anchors.length;

  const matrix = lines.map((line) => {
    const row = new Array<string>(colCount).fill('');
    for (const cell of line.cells) {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < anchors.length; i++) {
        const d = Math.abs(cell.xStart - anchors[i]!);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      const escaped = cell.text.replace(/\|/g, '\\|').trim();
      row[bestIdx] = row[bestIdx] ? `${row[bestIdx]} ${escaped}` : escaped;
    }
    return row;
  });

  if (matrix.length === 0) return '';
  const header = matrix[0]!;
  const sep = header.map(() => '---');
  const body = matrix.slice(1);

  const formatRow = (r: string[]) => `| ${r.join(' | ')} |`;
  return [formatRow(header), formatRow(sep), ...body.map(formatRow)].join('\n');
}

function looksLikeHeading(line: VisualLine, medianFontSize: number): boolean {
  if (line.cells.length > 1) return false;
  const t = line.fullText;
  if (t.length < 3 || t.length > 110) return false;
  if (/^\d+([.,]\d+)?%?$/.test(t)) return false;
  if (line.fontSize >= medianFontSize * 1.18) return true;
  if (/^(\d+(\.\d+)*\.?\s+)[A-Z]/.test(t) && !t.endsWith('.')) return true;
  if (/^(Section|Article|Appendix|Chapter)\s+\w+/i.test(t) && t.length < 80) return true;
  return false;
}

export async function parsePdfBuffer(buffer: Buffer): Promise<ParsedDocument> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    disableFontFace: true,
    verbosity: 0,
  });

  const pdf = await loadingTask.promise;
  const pageCount = pdf.numPages;
  const pageLinesList: { pageNumber: number; lines: VisualLine[] }[] = [];
  const allFontSizes: number[] = [];

  for (let p = 1; p <= pageCount; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const spans: RawSpan[] = [];

    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const t = item.transform as number[];
      const fontSize = Math.max(6, Math.hypot(t[0] ?? 0, t[1] ?? 0) || item.height || 10);
      allFontSizes.push(fontSize);
      spans.push({
        text: item.str,
        x: t[4] ?? 0,
        y: t[5] ?? 0,
        width: item.width ?? 0,
        height: item.height ?? fontSize,
        fontSize,
      });
    }

    pageLinesList.push({
      pageNumber: p,
      lines: buildVisualLines(spans),
    });
  }

  const medianFont = median(allFontSizes);
  const blocks: ParsedBlock[] = [];
  const headings: string[] = [];
  let currentHeading: string | null = null;
  let tableCount = 0;

  for (const { pageNumber, lines } of pageLinesList) {
    let i = 0;
    let paragraphBuffer: string[] = [];

    const flushParagraph = () => {
      if (paragraphBuffer.length > 0) {
        blocks.push({
          type: 'paragraph',
          pageNumber,
          sectionHeading: currentHeading,
          text: paragraphBuffer.join(' ').replace(/\s+/g, ' ').trim(),
        });
        paragraphBuffer = [];
      }
    };

    while (i < lines.length) {
      const line = lines[i]!;

      // Greedily find a contiguous multi-column table block
      if (line.cells.length >= 2) {
        let j = i + 1;
        while (j < lines.length && lines[j]!.cells.length >= 2) {
          j++;
        }
        const candidateLines = lines.slice(i, j);
        if (linesLookLikeTable(candidateLines)) {
          flushParagraph();
          const mdTable = formatLinesAsMarkdownTable(candidateLines);
          if (mdTable) {
            tableCount++;
            blocks.push({
              type: 'table',
              pageNumber,
              sectionHeading: currentHeading,
              text: mdTable,
            });
          }
          i = j;
          continue;
        }
      }

      if (looksLikeHeading(line, medianFont)) {
        flushParagraph();
        currentHeading = line.fullText;
        headings.push(currentHeading);
        blocks.push({
          type: 'heading',
          pageNumber,
          sectionHeading: currentHeading,
          text: currentHeading,
        });
        i++;
        continue;
      }

      paragraphBuffer.push(line.fullText);
      // Flush paragraph on clear sentence end + line break or large buffer
      if (paragraphBuffer.join(' ').length >= 700 || /[.!?]$/.test(line.fullText) && paragraphBuffer.length >= 4) {
        flushParagraph();
      }
      i++;
    }

    flushParagraph();
  }

  const fullText = blocks.map((b) => b.text).join(' ');
  const wordCount = fullText.trim() ? fullText.trim().split(/\s+/).length : 0;

  return {
    pageCount,
    tableCount,
    wordCount,
    headings: [...new Set(headings)],
    blocks,
  };
}
