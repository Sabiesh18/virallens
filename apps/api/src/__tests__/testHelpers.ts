import fs from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createApp, type AppInstance } from '../app.js';

export interface TestServer {
  baseUrl: string;
  dataDir: string;
  instance: AppInstance;
  close: () => Promise<void>;
}

export async function startTestServer(): Promise<TestServer> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'virallens-test-'));
  const instance = createApp({
    dataDir,
    ragProvider: 'local',
    authSecret: 'test-secret-key-for-automated-suite',
  });

  const server = await new Promise<http.Server>((resolve) => {
    const s = instance.app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind test server');
  }

  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    dataDir,
    instance,
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
      instance.close();
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

/**
 * Generates a real valid multi-page PDF 1.4 binary buffer with positioned text items
 * so tests exercise pdfjs-dist coordinate-based table and heading reconstruction.
 */
export function buildRealPdfBuffer(pages: { items: { text: string; x: number; y: number; fontSize?: number }[] }[]): Buffer {
  const objects: string[] = [];

  const escapePdfText = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

  // 1: Catalog, 2: Pages, 3: Font
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  const pageObjIds: number[] = [];
  let nextId = 4;

  const pageEntries: { pageId: number; contentId: number; stream: string }[] = [];
  for (const page of pages) {
    const pageId = nextId++;
    const contentId = nextId++;
    pageObjIds.push(pageId);

    const ops = page.items
      .map((item) => {
        const size = item.fontSize ?? 11;
        return `BT /F1 ${size} Tf 1 0 0 1 ${item.x} ${item.y} Tm (${escapePdfText(item.text)}) Tj ET`;
      })
      .join('\n');

    pageEntries.push({ pageId, contentId, stream: ops });
  }

  objects.push(`2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>\nendobj\n`);
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');

  for (const entry of pageEntries) {
    objects.push(
      `${entry.pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${entry.contentId} 0 R >>\nendobj\n`,
    );
    const len = Buffer.byteLength(entry.stream, 'utf8');
    objects.push(
      `${entry.contentId} 0 obj\n<< /Length ${len} >>\nstream\n${entry.stream}\nendstream\nendobj\n`,
    );
  }

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}
