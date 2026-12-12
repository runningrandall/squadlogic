import { ValidationError } from '../lib/errors.js';
import type { CallUpListParserPort, ParsedCallUpList } from '../ports/callup-list-parser.js';
import { detectCallUpListFormat } from './callup-list-format.js';
import { parseCallUpList as parseCallUpListXlsx } from './callup-list-parser.js';
import { parseCallUpListPdf } from './callup-list-pdf-parser.js';

export class CallUpListParserAdapter implements CallUpListParserPort {
  async parse(buffer: Buffer): Promise<ParsedCallUpList> {
    const format = detectCallUpListFormat(buffer);
    if (!format) {
      throw new ValidationError('Unsupported call-up list file. Upload a .xlsx or .pdf file.');
    }

    return format === 'pdf'
      ? parseCallUpListPdf(buffer)
      : parseCallUpListXlsx(buffer);
  }
}
