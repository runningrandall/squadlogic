import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { CallUpListParserAdapter } from '../callup-list-parser-adapter.js';
import { ValidationError } from '../../lib/errors.js';

const HEADER_ROW = ['STAGING', 'CALLUP', 'PLATE', 'Region', 'NAME', 'DIV', 'GRD', 'TEAM', 'CONTEST'];

async function buildXlsxFixture(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Sheet1');
  sheet.addRow(HEADER_ROW);
  sheet.addRow(['Varsity Boys']);
  sheet.addRow(['STAGING TIME: 09/20/2025 @ 10:05 AM']);
  sheet.addRow(['START TIME: 09/20/2025 @ 10:20 AM']);
  sheet.addRow(['10:05 AM', 1, '10001', '5', 'MAX POWER', '2', '11', 'Lehi HS', 'Varsity Boys']);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

async function buildPdfFixture(): Promise<Buffer> {
  const PDFDocument = (await import('pdfkit')).default;
  const doc = new PDFDocument({ size: 'LETTER', margins: { top: 40, bottom: 40, left: 40, right: 40 } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  doc.fontSize(9);
  for (const line of [
    'Varsity Boys',
    'STAGING TIME: 09/20/2025 @ 10:05 AM',
    'START TIME: 09/20/2025 @ 10:20 AM',
    '10:05 AM 1 10001 5 MAX POWER 2 11 Lehi HS Varsity Boys',
  ]) {
    doc.text(line, doc.page.margins.left, doc.y, { lineBreak: false });
    doc.moveDown(0.6);
  }
  doc.end();
  return done;
}

describe('CallUpListParserAdapter', () => {
  const adapter = new CallUpListParserAdapter();

  it('auto-detects and parses .xlsx call-up lists', async () => {
    const result = await adapter.parse(await buildXlsxFixture());
    expect(result.eventDate).toBe('2025-09-20');
    expect(result.categories).toHaveLength(1);
    expect(result.categories[0].participants).toHaveLength(1);
    expect(result.categories[0].participants[0].team).toBe('Lehi HS');
  });

  it('auto-detects and parses .pdf call-up lists', async () => {
    const result = await adapter.parse(await buildPdfFixture());
    expect(result.eventDate).toBe('2025-09-20');
    expect(result.categories).toHaveLength(1);
    expect(result.categories[0].participants[0].team).toBe('Lehi HS');
  });

  it('throws ValidationError for unsupported file buffers', async () => {
    await expect(adapter.parse(Buffer.from('plain text'))).rejects.toThrow(ValidationError);
    await expect(adapter.parse(Buffer.from('plain text'))).rejects.toThrow(
      'Unsupported call-up list file',
    );
  });
});
