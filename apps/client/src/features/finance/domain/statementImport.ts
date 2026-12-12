import Papa from "papaparse";
import { Unzip, UnzipInflate, UnzipPassThrough, Unzlib } from "fflate";
import { SaxesParser } from "saxes";
import { parseRupeesToPaise } from "./money.ts";

export const STATEMENT_LIMITS = {
  csvBytes: 512 * 1024,
  xlsxBytes: 2 * 1024 * 1024,
  pdfBytes: 1024 * 1024,
  csvRows: 300,
  columns: 32,
  xlsxExpandedBytes: 8 * 1024 * 1024,
  xlsxEntryBytes: 2 * 1024 * 1024,
  xlsxCells: 20_000,
  pdfPages: 12,
  pdfTextBytes: 256 * 1024,
  batchRows: 250,
} as const;

export type StatementFormat = "csv" | "xlsx" | "pdf";
export type DateOrder = "day-first" | "month-first" | null;
export type StatementSide = "debit" | "credit";
export type StatementRow = {
  rowNo: number;
  sourceLocator: string;
  raw: string[];
  bookingDate: string | null;
  description: string;
  reference: string;
  side: StatementSide | null;
  amountMinor: string | null;
  runningBalanceMinor: string | null;
  error: string | null;
};
export type ColumnMapping = {
  headerRow: number;
  date: number | null;
  description: number | null;
  reference: number | null;
  debit: number | null;
  credit: number | null;
  amount: number | null;
  balance: number | null;
  currency: number | null;
};
export type ParsedStatement = {
  format: StatementFormat;
  sheetIndex: number;
  headers: string[];
  rows: string[][];
  mapping: ColumnMapping | null;
  dateOrder: DateOrder;
  decimalOrder: "dot" | "comma" | null;
  sourceLocators?: string[];
  excelDate1904?: boolean;
  sheetNames?: string[];
};
export type XlsxSheetExtraction = {
  sheetNames: string[];
  date1904: boolean;
  rows: Array<Array<{ address: string; type: string; value: string }>>;
};
export type XlsxSheetExtractor = (bytes: Uint8Array, sheetIndex: number) => Promise<XlsxSheetExtraction>;

const utf8 = new TextDecoder("utf-8", { fatal: true });
const decoder = new TextDecoder();
const MAX_MINOR = 100_000_000_000_000n;

export function detectStatementFormat(bytes: Uint8Array, filename: string): StatementFormat {
  if (!bytes.length) throw new Error("The selected file is empty.");
  const extension = filename.toLowerCase().split(".").pop();
  const pdf = bytes.length >= 5 && decoder.decode(bytes.subarray(0, 5)) === "%PDF-";
  const zip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b
    && [0x03, 0x05, 0x07].includes(bytes[2]) && [0x04, 0x06, 0x08].includes(bytes[3]);
  if (pdf && extension === "pdf") return "pdf";
  if (zip && extension === "xlsx") return "xlsx";
  if (extension === "csv" && !pdf && !zip) return "csv";
  throw new Error("File extension and content do not match a supported statement format.");
}

function boundedUtf8(bytes: Uint8Array, maximum: number): string {
  if (bytes.byteLength > maximum) throw new Error("The selected file exceeds the supported size limit.");
  try {
    return utf8.decode(bytes).replace(/^\uFEFF/, "");
  } catch {
    throw new Error("This file is not valid UTF-8. Export it as UTF-8 CSV and try again.");
  }
}

function detectHeader(rows: string[][]): number {
  let bestRow = -1;
  let bestScore = 0;
  for (let rowIndex = 0; rowIndex < Math.min(rows.length, 25); rowIndex++) {
    const text = rows[rowIndex].map(value => value.trim().toLocaleLowerCase("en-IN")).join(" | ");
    const score = Number(/date|datum|txn|transaction|posting|value/.test(text))
      + Number(/description|beschreibung|narration|particular|details|merchant|referenz|reference/.test(text))
      + Number(/amount|betrag|debit|belastung|withdrawal|credit|gutschrift|deposit/.test(text));
    if (score > bestScore) {
      bestScore = score;
      bestRow = rowIndex;
    }
  }
  if (bestRow < 0 || bestScore < 3) throw new Error("Could not identify a supported statement header. Choose a header row and map the columns manually.");
  return bestRow;
}

function findColumn(headers: string[], pattern: RegExp): number | null {
  const matches = headers.flatMap((header, index) => pattern.test(header) ? [index] : []);
  return matches.length === 1 ? matches[0] : null;
}

export function suggestColumnMapping(rows: string[][], headerRow?: number): ColumnMapping {
  const resolvedHeader = headerRow ?? detectHeader(rows);
  if (resolvedHeader < 0 || resolvedHeader >= rows.length) throw new Error("Choose a valid header row.");
  const headers = rows[resolvedHeader].map(value => value.trim().toLocaleLowerCase("en-IN"));
  const date = findColumn(headers, /^(date|datum|txn date|transaction date|posting date|value date|book date)$/);
  const description = findColumn(headers, /^(description|beschreibung|narration|particulars?|details|merchant)$/);
  if (date === null || description === null) throw new Error("Map one date column and one description column.");
  const debit = findColumn(headers, /^(debit|belastung|withdrawal|withdrawals|dr|paid out|debit amount)$/);
  const credit = findColumn(headers, /^(credit|gutschrift|deposit|deposits|cr|paid in|credit amount)$/);
  const amount = debit === null && credit === null ? findColumn(headers, /^(amount|transaction amount|value)$/) : null;
  if (amount === null && (debit === null || credit === null)) throw new Error("Map either one signed amount or both debit and credit columns.");
  return {
    headerRow: resolvedHeader,
    date,
    description,
    reference: findColumn(headers, /^(reference|referenz|ref|reference no|transaction id|utr|cheque no)$/),
    debit,
    credit,
    amount,
    balance: findColumn(headers, /^(balance|saldo|running balance|closing balance)$/),
    currency: findColumn(headers, /^(currency|ccy|currency code|währung|waehrung)$/),
  };
}

export async function parseCsvStatement(bytes: Uint8Array): Promise<ParsedStatement> {
  const text = boundedUtf8(bytes, STATEMENT_LIMITS.csvBytes);
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(text)) throw new Error("CSV contains unsupported control characters.");
  const headerLine = text.split(/\r?\n/).slice(0, 25).join("\n");
  const delimiterCounts = [",", ";", "\t"].map(delimiter => {
    let count = 0;
    let quoted = false;
    for (let index = 0; index < headerLine.length; index++) {
      if (headerLine[index] === '"') {
        if (quoted && headerLine[index + 1] === '"') index++;
        else quoted = !quoted;
      } else if (!quoted && headerLine[index] === delimiter) count++;
    }
    return { delimiter, count };
  }).sort((a, b) => b.count - a.count);
  if (!delimiterCounts[0]?.count || delimiterCounts[0].count === delimiterCounts[1]?.count) {
    throw new Error("Choose a comma, semicolon or tab delimited CSV.");
  }
  const parsed = Papa.parse<string[]>(text, { delimiter: delimiterCounts[0].delimiter, header: false, dynamicTyping: false, skipEmptyLines: false, quoteChar: '"', escapeChar: '"' });
  if (parsed.errors.length) throw new Error("CSV quoting or row structure is malformed. No rows were imported.");
  if (!parsed.meta.delimiter || ![",", ";", "\t"].includes(parsed.meta.delimiter)) throw new Error("Use a comma, semicolon or tab delimited CSV.");
  const rows = parsed.data.map(row => row.map(value => String(value ?? "")));
  if (rows.length > STATEMENT_LIMITS.csvRows || rows.some(row => row.length > STATEMENT_LIMITS.columns || row.some(cell => new TextEncoder().encode(cell).length > 1024))) {
    throw new Error("CSV exceeds the supported row, column or cell limit.");
  }
  let mapping: ColumnMapping | null = null;
  try { mapping = suggestColumnMapping(rows); } catch { /* Keep raw rows available for explicit manual header/column mapping. */ }
  return { format: "csv", sheetIndex: 0, headers: rows[mapping?.headerRow ?? 0] ?? [], rows, mapping, dateOrder: null, decimalOrder: null };
}

type ZipPart = { name: string; method: number; compressed: number; expanded: number; crc: number; offset: number; flags: number };

function inspectZipDirectory(bytes: Uint8Array): ZipPart[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = Math.max(0, bytes.length - 65_557); i <= bytes.length - 22; i++) {
    if (view.getUint32(i, true) === 0x06054b50) eocd = i;
  }
  if (eocd < 0 || eocd + 22 + view.getUint16(eocd + 20, true) !== bytes.length) throw new Error("XLSX ZIP directory is missing or malformed.");
  const disk = view.getUint16(eocd + 4, true);
  const centralDisk = view.getUint16(eocd + 6, true);
  const diskCount = view.getUint16(eocd + 8, true);
  const count = view.getUint16(eocd + 10, true);
  const centralSize = view.getUint32(eocd + 12, true);
  const centralOffset = view.getUint32(eocd + 16, true);
  if (disk || centralDisk || diskCount !== count || count < 1 || count > 64
    || count === 0xffff || centralOffset + centralSize !== eocd) throw new Error("XLSX multi-disk and ZIP64 archives are unsupported.");
  const parts: ZipPart[] = [];
  let cursor = centralOffset;
  let totalExpanded = 0;
  for (let i = 0; i < count; i++) {
    if (view.getUint32(cursor, true) !== 0x02014b50) throw new Error("XLSX ZIP directory entry is malformed.");
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const crc = view.getUint32(cursor + 16, true);
    const compressed = view.getUint32(cursor + 20, true);
    const expanded = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const startDisk = view.getUint16(cursor + 34, true);
    const offset = view.getUint32(cursor + 42, true);
    const name = utf8.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    cursor += 46 + nameLength + extraLength + commentLength;
    if (startDisk || (flags & ~0x0808) !== 0 || ![0, 8].includes(method) || !name || name.startsWith("/")
      || name.includes("..") || name.includes("\\") || nameLength > 256 || compressed === 0xffffffff || expanded === 0xffffffff
      || expanded > STATEMENT_LIMITS.xlsxEntryBytes || compressed > STATEMENT_LIMITS.xlsxBytes
      || expanded > compressed * 100 && compressed > 0 || compressed === 0 && expanded > 0) throw new Error("XLSX contains an unsupported or oversized ZIP entry.");
    totalExpanded += expanded;
    if (totalExpanded > STATEMENT_LIMITS.xlsxExpandedBytes) throw new Error("XLSX expanded content exceeds the supported limit.");
    if (parts.some(part => part.name === name)) throw new Error("XLSX contains duplicate ZIP paths.");
    parts.push({ name, method, compressed, expanded, crc, offset, flags });
  }
  if (cursor !== eocd || !parts.some(part => part.name === "[Content_Types].xml") || !parts.some(part => part.name === "xl/workbook.xml")) {
    throw new Error("XLSX does not contain a valid workbook package.");
  }
  const ranges: [number, number][] = [];
  for (const part of parts) {
    const offset = part.offset;
    if (offset + 30 > centralOffset || view.getUint32(offset, true) !== 0x04034b50) throw new Error("XLSX local ZIP entry is malformed.");
    const localFlags = view.getUint16(offset + 6, true);
    const localMethod = view.getUint16(offset + 8, true);
    const localNameLength = view.getUint16(offset + 26, true);
    const localExtraLength = view.getUint16(offset + 28, true);
    const localName = utf8.decode(bytes.subarray(offset + 30, offset + 30 + localNameLength));
    const dataStart = offset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + part.compressed;
    if (localFlags !== part.flags || localMethod !== part.method || localName !== part.name || dataEnd > centralOffset) throw new Error("XLSX ZIP headers disagree.");
    if (!(part.flags & 8) && (view.getUint32(offset + 14, true) !== part.crc || view.getUint32(offset + 18, true) !== part.compressed || view.getUint32(offset + 22, true) !== part.expanded)) {
      throw new Error("XLSX ZIP size or checksum header disagrees.");
    }
    if (part.flags & 8) {
      let descriptor = dataEnd;
      if (descriptor + 4 <= centralOffset && view.getUint32(descriptor, true) === 0x08074b50) descriptor += 4;
      if (descriptor + 12 > centralOffset || view.getUint32(descriptor, true) !== part.crc
        || view.getUint32(descriptor + 4, true) !== part.compressed || view.getUint32(descriptor + 8, true) !== part.expanded) throw new Error("XLSX ZIP data descriptor is malformed.");
      ranges.push([offset, descriptor + 12]);
    } else ranges.push([offset, dataEnd]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < ranges.length; i++) if (ranges[i][0] < ranges[i - 1][1]) throw new Error("XLSX ZIP entries overlap.");
  return parts;
}

async function extractXlsxParts(bytes: Uint8Array, parts: ZipPart[]): Promise<Map<string, Uint8Array>> {
  const expected = new Map(parts.map(part => [part.name, part]));
  const outputs = new Map<string, Uint8Array[]>();
  const totals = new Map<string, number>();
  let total = 0;
  let finished = 0;
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fail = (message: string) => { if (!settled) { settled = true; clearTimeout(timer); reject(new Error(message)); } };
    const unzip = new Unzip(file => {
      const part = expected.get(file.name);
      if (!part || file.compression !== part.method) { fail("XLSX ZIP entry is not allowlisted."); return; }
      outputs.set(file.name, []);
      file.ondata = (error, chunk, final) => {
        if (error || !chunk) { fail("XLSX decompression failed."); return; }
        const size = (totals.get(file.name) ?? 0) + chunk.length;
        total += chunk.length;
        if (size > part.expanded || size > STATEMENT_LIMITS.xlsxEntryBytes || total > STATEMENT_LIMITS.xlsxExpandedBytes) {
          fail("XLSX actual expanded size exceeds the declared limit.");
          return;
        }
        totals.set(file.name, size);
        outputs.get(file.name)?.push(chunk);
        if (final) {
          if (size !== part.expanded) { fail("XLSX expanded length differs from its directory entry."); return; }
          finished++;
          if (finished === parts.length && !settled) {
            settled = true;
            clearTimeout(timer);
            const result = new Map<string, Uint8Array>();
            for (const [name, chunks] of outputs) {
              const all = new Uint8Array(totals.get(name) ?? 0);
              let cursor = 0;
              for (const chunk of chunks) { all.set(chunk, cursor); cursor += chunk.length; }
              const part = expected.get(name);
              if (!part || crc32(all) !== part.crc) { fail("XLSX ZIP checksum does not match its directory entry."); return; }
              result.set(name, all);
            }
            resolve(result);
          }
        }
      };
      file.start();
    });
    unzip.register(UnzipPassThrough);
    unzip.register(UnzipInflate);
    try {
      timer = setTimeout(() => fail("XLSX decompression did not finish within the resource limit."), 10_000);
      for (let offset = 0; offset < bytes.length; offset += 64 * 1024) {
        unzip.push(bytes.subarray(offset, Math.min(offset + 64 * 1024, bytes.length)), offset + 64 * 1024 >= bytes.length);
      }
    } catch { fail("XLSX ZIP structure is malformed."); }
  });
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function inspectXml(parts: Map<string, Uint8Array>): Map<string, Map<string, string>> {
  const rawNumbers = new Map<string, Map<string, string>>();
  let totalCells = 0;
  for (const [name, bytes] of parts) {
    if (!name.endsWith(".xml") && !name.endsWith(".rels")) continue;
    const xml = boundedUtf8(bytes, STATEMENT_LIMITS.xlsxEntryBytes);
    if (/<!\s*(doctype|entity)|<\?xml-stylesheet|\bTargetMode\s*=\s*["']External/i.test(xml)) throw new Error("XLSX XML entities or external links are unsupported.");
    const parser = new SaxesParser({ xmlns: false });
    let depth = 0;
    let cell = "";
    let value = "";
    let inValue = false;
    let formula = false;
    let cellCount = 0;
    parser.on("opentag", tag => {
      depth++;
      if (depth > 32) throw new Error("XLSX XML is nested too deeply.");
      if (tag.name === "c") { cell = String(tag.attributes.r ?? ""); value = ""; formula = false; cellCount++; }
      if (tag.name === "v" && cell) { inValue = true; value = ""; }
      if (tag.name === "f") formula = true;
    });
    parser.on("text", chunk => { if (inValue) value += chunk; });
    parser.on("closetag", tag => {
      if (tag.name === "v" && cell) inValue = false;
      if (tag.name === "c") {
        if (formula) throw new Error("XLSX formulas are unsupported in transaction statements.");
        if (cell && value && /^[A-Z]{1,3}[1-9]\d*$/.test(cell)) {
          const values = rawNumbers.get(name) ?? new Map<string, string>();
          values.set(cell, value);
          rawNumbers.set(name, values);
        }
        cell = "";
      }
      depth--;
    });
    parser.write(xml).close();
    totalCells += cellCount;
    if (cellCount > STATEMENT_LIMITS.xlsxCells || totalCells > STATEMENT_LIMITS.xlsxCells) throw new Error("XLSX contains too many cells.");
  }
  return rawNumbers;
}

export async function parseXlsxStatement(bytes: Uint8Array, sheetIndex: number, extractSheet: XlsxSheetExtractor): Promise<ParsedStatement> {
  if (bytes.byteLength > STATEMENT_LIMITS.xlsxBytes) throw new Error("XLSX exceeds the supported file size limit.");
  const parts = await extractXlsxParts(bytes, inspectZipDirectory(bytes));
  const rawNumbers = inspectXml(parts);
  if (typeof extractSheet !== "function") throw new Error("The isolated XLSX parser is unavailable. Retry after the local parser worker loads.");
  const extraction = await extractSheet(bytes.slice(), sheetIndex);
  if (!extraction || !Array.isArray(extraction.sheetNames) || extraction.sheetNames.length < 1 || extraction.sheetNames.length > 5
    || !Number.isInteger(sheetIndex) || sheetIndex < 1 || sheetIndex > extraction.sheetNames.length || typeof extraction.date1904 !== "boolean"
    || !Array.isArray(extraction.rows) || extraction.rows.length < 1 || extraction.rows.length > 300) {
    throw new Error("Choose one supported worksheet.");
  }
  let extractedCells = 0;
  for (const row of extraction.rows) {
    if (!Array.isArray(row) || row.length > 32) throw new Error("Worksheet range exceeds the supported row or column limits.");
    extractedCells += row.length;
    if (extractedCells > STATEMENT_LIMITS.xlsxCells) throw new Error("Worksheet contains too many cells.");
    for (const cell of row) if (!cell || typeof cell.address !== "string" || !/^[A-Z]{1,3}[1-9]\d*$/.test(cell.address)
      || typeof cell.type !== "string" || cell.type.length > 1 || typeof cell.value !== "string" || cell.value.length > 8192) {
      throw new Error("The isolated XLSX parser returned invalid cells.");
    }
  }
  const workbookXml = boundedUtf8(parts.get("xl/workbook.xml")!, STATEMENT_LIMITS.xlsxEntryBytes);
  const relationships = boundedUtf8(parts.get("xl/_rels/workbook.xml.rels")!, STATEMENT_LIMITS.xlsxEntryBytes);
  const sheetAttributes = [...workbookXml.matchAll(/<sheet\b([^>]*)\/?\s*>/g)][sheetIndex - 1]?.[1];
  const relationshipId = sheetAttributes && /\br:id="([^"]+)"/.exec(sheetAttributes)?.[1];
  const relationship = relationshipId && [...relationships.matchAll(/<Relationship\b([^>]*)\/?\s*>/g)]
    .map(match => match[1]).find(attributes => new RegExp(`\\bId="${relationshipId}"`).test(attributes));
  const target = relationship && /\bTarget="([^"]+)"/.exec(relationship)?.[1];
  if (!target || target.includes("..") || target.startsWith("/")) throw new Error("Selected XLSX worksheet relationship is invalid.");
  const xmlPath = `xl/${target.replace(/^xl\//, "")}`;
  const sheetNumbers = rawNumbers.get(xmlPath) ?? new Map<string, string>();
  const rows = extraction.rows.map(row => row.map(cell => {
    if (cell.type === "f") throw new Error("XLSX formulas are unsupported in transaction statements.");
    if (cell.type === "n") {
      const raw = sheetNumbers.get(cell.address);
      if (raw === undefined) throw new Error("XLSX numeric value is missing from its verified worksheet source.");
      return raw;
    }
    return cell.value;
  }));
  let mapping: ColumnMapping | null = null;
  try { mapping = suggestColumnMapping(rows); } catch { /* Let the owner select a header and map the retained bounded rows. */ }
  return { format: "xlsx", sheetIndex, headers: rows[mapping?.headerRow ?? 0] ?? [], rows, mapping, dateOrder: null, decimalOrder: null,
    excelDate1904: extraction.date1904, sheetNames: extraction.sheetNames.slice() };
}

export function parsePdfStatementPages(pages: Array<{ page: number; items: Array<{ text: string; x: number; y: number; end: boolean }> }>): ParsedStatement {
  if (!pages.length || pages.length > STATEMENT_LIMITS.pdfPages) throw new Error("PDF page count exceeds the supported limit.");
  const pageLines: Array<Array<{ page: number; items: Array<{ text: string; x: number; y: number; end: boolean }>;
    cells: string[]; locator: string }>> = [];
  let logicalLine = 0;
  for (const page of pages) {
    const sorted = [...page.items].sort((a, b) => b.y - a.y || a.x - b.x);
    const bands: Array<{ y: number; items: typeof sorted }> = [];
    for (const item of sorted) {
      const band = bands.find(candidate => Math.abs(candidate.y - item.y) <= 2);
      if (band) band.items.push(item);
      else bands.push({ y: item.y, items: [item] });
    }
    const lines: Array<{ page: number; items: typeof sorted; cells: string[]; locator: string }> = [];
    for (const band of bands) {
      const items = band.items.sort((a, b) => a.x - b.x).filter(item => item.text.trim());
      if (!items.length) continue;
      logicalLine++;
      const pipeText = items.length === 1 ? items[0].text : "";
      const cells = pipeText.includes("|") ? pipeText.split("|").map(cell => cell.trim()) : items.map(item => item.text.trim());
      lines.push({ page: page.page, items, cells, locator: `pdf:${page.page}:${logicalLine}` });
    }
    pageLines.push(lines);
  }
  const headers = pageLines.map(lines => {
    if (!lines.length) throw new Error("PDF page has no supported statement table.");
    const headerRow = detectHeader(lines.map(line => line.cells));
    const line = lines[headerRow]!;
    return { line, cells: line.cells.map(value => value.replace(/\s+/g, " ").trim()) };
  });
  const header = headers[0]!.cells;
  const headerKey = header.map(value => value.toLocaleLowerCase("en-IN").replace(/\s+/g, " ").trim()).join("|");
  if (headers.some(item => item.cells.map(value => value.toLocaleLowerCase("en-IN").replace(/\s+/g, " ").trim()).join("|") !== headerKey)) {
    throw new Error("PDF pages use inconsistent statement table headers.");
  }
  const headerAnchors = headers[0]!.line.cells.length === 1 && headers[0]!.line.cells[0]!.includes("|")
    ? [] : headers[0]!.line.items.map(item => item.x);
  const anchors = headerAnchors.length === header.length ? headerAnchors : [];
  const rows: string[][] = [];
  const locators: string[] = [];
  for (let pageIndex = 0; pageIndex < pageLines.length; pageIndex++) {
    const pageHeader = headers[pageIndex]!.line;
    let afterHeader = false;
    for (const line of pageLines[pageIndex]!) {
      const normalized = line.cells.map(value => value.toLocaleLowerCase("en-IN").replace(/\s+/g, " ").trim()).join("|");
      if (line === pageHeader || normalized === headerKey) { afterHeader = true; continue; }
      if (!afterHeader) throw new Error("PDF statement rows appear before the supported table header.");
      let cells = line.cells;
      if (!(cells.length === 1 && cells[0]!.includes("|")) && cells.length !== header.length) {
        if (anchors.length !== header.length) throw new Error("PDF row columns are ambiguous. Correct the statement or use CSV/XLSX.");
        const grouped = Array.from({ length: header.length }, () => "");
        for (const item of line.items) {
          let best = 0;
          for (let i = 1; i < anchors.length; i++) if (Math.abs(item.x - anchors[i]!) < Math.abs(item.x - anchors[best]!)) best = i;
          grouped[best] = grouped[best] ? `${grouped[best]} ${item.text.trim()}` : item.text.trim();
        }
        cells = grouped;
      }
      if (cells.length !== header.length) throw new Error("PDF row columns are ambiguous. Correct the statement or use CSV/XLSX.");
      rows.push(cells);
      locators.push(line.locator);
    }
  }
  if (rows.length < 1) throw new Error("PDF has no recognizable transaction rows.");
  const mapping = suggestColumnMapping([header, ...rows], 0);
  const mappedRows = [header, ...rows];
  return { format: "pdf", sheetIndex: 0, headers: header, rows: mappedRows, mapping, dateOrder: null, decimalOrder: null, sourceLocators: ["", ...locators] };
}

export function parseStatementDate(value: string, order: DateOrder, excelDate1904 = false, allowExcelSerial = false): string {
  const input = value.trim();
  let match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(input);
  let year: number; let month: number; let day: number;
  if (match) [, year, month, day] = match.map(Number) as [string, number, number, number];
  else if (allowExcelSerial && /^\d+(?:\.\d+)?$/.test(input)) {
    const serial = Number(input);
    if (!Number.isSafeInteger(serial) || serial < (excelDate1904 ? 0 : 1)) throw new Error("Excel date serial is invalid.");
    if (!excelDate1904 && serial === 60) throw new Error("Excel's fictitious 1900 leap day is not a valid transaction date.");
    const base = excelDate1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
    const adjustedBase = !excelDate1904 && serial < 60 ? Date.UTC(1899, 11, 31) : base;
    const date = new Date(adjustedBase + serial * 86_400_000);
    year = date.getUTCFullYear(); month = date.getUTCMonth() + 1; day = date.getUTCDate();
  } else {
    match = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(input);
    if (!match) throw new Error("Date must use a supported four digit year format.");
    if (!order) throw new Error("Confirm whether numeric dates use day first or month first.");
    const first = Number(match[1]); const second = Number(match[2]);
    year = Number(match[3]); month = order === "day-first" ? second : first; day = order === "day-first" ? first : second;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day || year < 1900 || year > 9999) throw new Error("Date is not a valid calendar day.");
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function parseStatementAmount(value: string, decimalOrder: "dot" | "comma" | null, allowZero = false): bigint {
  let input = value.trim().replace(/₹/g, "").replace(/\s+/g, " ");
  if (!input) throw new Error("Amount is missing.");
  input = input.replace(/\b(?:INR|Rs\.?|Rupees?)\b/gi, "").trim();
  const marker = /\s+(CR|DR)$/i.exec(input)?.[1]?.toLocaleUpperCase("en-IN");
  if (marker) input = input.replace(/\s+(?:CR|DR)$/i, "").trim();
  const parentheses = input.startsWith("(") && input.endsWith(")");
  if (input.includes("(") !== input.includes(")") || input.includes("(") && !parentheses) throw new Error("Amount has malformed negative notation.");
  const negative = parentheses || marker === "DR" || input.startsWith("-");
  const positive = marker === "CR" || input.startsWith("+");
  if (negative && positive) throw new Error("Amount has conflicting signs.");
  input = input.replace(/[()]/g, "").replace(/^[+-]/, "").trim();
  let order = decimalOrder;
  if (!order && /[.,]/.test(input)) {
    const lastDot = input.lastIndexOf(".");
    const lastComma = input.lastIndexOf(",");
    const last = Math.max(lastDot, lastComma);
    const tail = input.length - last - 1;
    if (lastDot >= 0 && lastComma >= 0 && tail >= 1 && tail <= 2) order = lastDot > lastComma ? "dot" : "comma";
    else if (lastDot < 0 && (input.match(/,/g)?.length ?? 0) === 1 && tail >= 1 && tail <= 2) order = "comma";
    else if (lastComma < 0 && (input.match(/\./g)?.length ?? 0) === 1 && tail >= 1 && tail <= 2) order = "dot";
    else throw new Error("Confirm the statement decimal and grouping convention.");
  }
  const separator = order === "comma" ? "," : order === "dot" ? "." : null;
  const grouping = order === "comma" ? "." : order === "dot" ? "," : null;
  let normalized = input;
  if (/[.,]/.test(input)) {
    if (!separator) throw new Error("Confirm the statement decimal and grouping convention.");
    const split = input.split(separator);
    if (split.length > 2) throw new Error("Amount separators are ambiguous. Choose the decimal convention.");
    const integer = split[0] ?? "";
    const fraction = split[1];
    const western = /^\d{1,3}(?:GROUP\d{3})+$/.source.replaceAll("GROUP", grouping ?? "");
    const indian = /^\d{1,2}(?:GROUP\d{2})*GROUP\d{3}$/.source.replaceAll("GROUP", grouping ?? "");
    const ungrouped = /^\d+$/;
    if (!ungrouped.test(integer) && !new RegExp(western.slice(1, -1)).test(integer) && !new RegExp(indian.slice(1, -1)).test(integer)) {
      throw new Error("Amount grouping is invalid.");
    }
    if (fraction !== undefined && !/^\d{1,2}$/.test(fraction)) throw new Error("Amounts cannot contain fractional paise.");
    normalized = `${integer.split(grouping ?? "\0").join("")}${fraction === undefined ? "" : `.${fraction}`}`;
  } else if (!/^\d+$/.test(input)) throw new Error("Amount contains unsupported characters.");
  const amount = parseRupeesToPaise(normalized, allowZero);
  return negative ? -amount : amount;
}

export function normalizeStatementRows(statement: ParsedStatement): StatementRow[] {
  if (!statement.mapping) throw new Error("Choose a header row and map the date, description and amount columns before previewing transactions.");
  const mapping = statement.mapping;
  if (mapping.date === null || mapping.description === null
    || mapping.amount === null && (mapping.debit === null || mapping.credit === null)) {
    throw new Error("Map the date, description, and either a signed amount or both debit and credit columns.");
  }
  let rowNo = 0;
  return statement.rows.flatMap((cells, index) => {
    if (index <= mapping.headerRow || cells.every(cell => !cell.trim())) return [];
    const rawDate = cells[mapping.date!] ?? "";
    const description = (cells[mapping.description!] ?? "").trim();
    const reference = mapping.reference === null ? "" : (cells[mapping.reference] ?? "").trim();
    let bookingDate: string | null = null;
    let side: StatementSide | null = null;
    let amountMinor: string | null = null;
    let balanceMinor: string | null = null;
    let error: string | null = null;
    try {
      bookingDate = parseStatementDate(rawDate, statement.dateOrder, statement.excelDate1904, statement.format === "xlsx");
      if (mapping.currency !== null) {
        const currency = (cells[mapping.currency] ?? "").trim().toLocaleUpperCase("en-IN");
        if (currency && !["INR", "₹", "RS", "RS.", "RUPEES"].includes(currency)) throw new Error("Only INR statements are supported.");
      }
      if (mapping.amount !== null) {
        const signed = parseStatementAmount(cells[mapping.amount] ?? "", statement.decimalOrder);
        if (!signed) throw new Error("Zero amount rows cannot be imported.");
        side = signed < 0n ? "debit" : "credit";
        amountMinor = (signed < 0n ? -signed : signed).toString();
      } else {
        const debitText = (cells[mapping.debit!] ?? "").trim();
        const creditText = (cells[mapping.credit!] ?? "").trim();
        const debit = debitText ? parseStatementAmount(debitText, statement.decimalOrder, true) : 0n;
        const credit = creditText ? parseStatementAmount(creditText, statement.decimalOrder, true) : 0n;
        if (debit > 0n && credit > 0n || debit < 0n || credit < 0n) throw new Error("Debit and credit must be nonnegative and only one side may be nonzero.");
        if (debit === 0n && credit === 0n) throw new Error("Transaction amount is zero or missing.");
        side = debit > 0n ? "debit" : "credit";
        amountMinor = (debit > 0n ? debit : credit).toString();
      }
      if (BigInt(amountMinor) > MAX_MINOR) throw new Error("Amount exceeds the supported Finance transaction limit.");
      if (mapping.balance !== null && (cells[mapping.balance] ?? "").trim()) {
        balanceMinor = parseStatementAmount(cells[mapping.balance], statement.decimalOrder, true).toString();
      }
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "Review this row's date and amount.";
    }
    if (!description) error ??= "Description is required.";
    rowNo++;
    return [{ rowNo, sourceLocator: statement.sourceLocators?.[index] ?? `${statement.format}:${statement.sheetIndex}:${index + 1}`,
      raw: cells, bookingDate, description, reference, side, amountMinor, runningBalanceMinor: balanceMinor, error }];
  });
}

export function detectDuplicateCandidates(rows: StatementRow[], ledger: Array<{
  id: string; revision: string; status: string; booked_on: string; side: StatementSide; amount_minor: string; kind: string;
}>): Map<number, string[]> {
  const matches = new Map<number, string[]>();
  for (const row of rows) {
    if (!row.bookingDate || !row.side || !row.amountMinor) continue;
    const same = ledger.filter(item => item.status === "posted" && item.side === row.side && item.amount_minor === row.amountMinor
      && Math.abs(Date.parse(`${item.booked_on}T00:00:00Z`) - Date.parse(`${row.bookingDate}T00:00:00Z`)) <= 86_400_000);
    if (same.length) matches.set(row.rowNo, same.map(item => item.id));
  }
  return matches;
}

export function reconcileStatement(input: {
  openingMinor: bigint; existingLedgerOpeningMinor: bigint; existingLedgerClosingMinor: bigint;
  createdLegs: Array<{ side: StatementSide; amountMinor: bigint }>;
  statementClosingMinor: bigint | null;
}) {
  const delta = input.createdLegs.reduce((sum, leg) => sum + (leg.side === "credit" ? leg.amountMinor : -leg.amountMinor), 0n);
  const projectedClosing = input.existingLedgerClosingMinor + delta;
  return { ledgerOpening: input.existingLedgerOpeningMinor, ledgerClosing: input.existingLedgerClosingMinor, delta, projectedClosing,
    openingMatches: input.openingMinor === input.existingLedgerOpeningMinor,
    closingMatches: input.statementClosingMinor === null || input.statementClosingMinor === projectedClosing };
}

export function findTransferCandidates(sources: Array<{ sourceNo: number; accountId: string; rows: StatementRow[] }>) {
  const candidates: Array<{ debitSource: number; debitRow: number; creditSource: number; creditRow: number;
    fromAccount: string; toAccount: string; amountMinor: string }> = [];
  for (let debitSource = 0; debitSource < sources.length; debitSource++) {
    const from = sources[debitSource]!;
    for (let creditSource = 0; creditSource < sources.length; creditSource++) {
      const to = sources[creditSource]!;
      if (from.accountId === to.accountId) continue;
      for (const debit of from.rows) {
        if (!debit.bookingDate || debit.side !== "debit" || !debit.amountMinor) continue;
        for (const credit of to.rows) {
          if (credit.side !== "credit" || credit.amountMinor !== debit.amountMinor || credit.bookingDate !== debit.bookingDate) continue;
          candidates.push({ debitSource: from.sourceNo, debitRow: debit.rowNo, creditSource: to.sourceNo, creditRow: credit.rowNo,
            fromAccount: from.accountId, toAccount: to.accountId, amountMinor: debit.amountMinor });
        }
      }
    }
  }
  return candidates;
}

export function validateStatementPdfEnvelope(bytes: Uint8Array): void {
  if (bytes.length > STATEMENT_LIMITS.pdfBytes || bytes.length < 16) throw new Error("PDF exceeds the supported size limit or is truncated.");
  const text = decoder.decode(bytes);
  if (!/^%PDF-1\.[4-7](?:\r?\n|$)/.test(text) || (text.match(/startxref\s+\d+/g) ?? []).length !== 1
    || /\/(?:Encrypt|ObjStm|XRef|OpenAction|AA|JavaScript|JS|EmbeddedFiles|Launch|RichMedia|AcroForm|XFA|Subtype\s*\/Image|Type\s*\/XObject)\b/.test(text)
    || /\/Filter\s*\[(?!\s*\/FlateDecode\s*\])|\/Filter\s*\/(?!FlateDecode\b)/.test(text)
    || /\/Prev\s+\d+|\/Length\s+\d+\s+\d+\s+R/.test(text)) throw new Error("PDF is outside the supported text statement profile.");
  const xrefOffset = Number(/startxref\s+(\d+)/.exec(text)?.[1]);
  if (!Number.isSafeInteger(xrefOffset) || !/^xref\r?\n/.test(text.slice(xrefOffset))) throw new Error("PDF cross reference table is malformed.");
  if (/\/(?:FontFile2?|FontFile3|FontDescriptor|Form)\b/.test(text)) throw new Error("PDF embedded fonts and form content are unsupported.");
  const xref = /^xref\r?\n([\s\S]*?)trailer\b/.exec(text.slice(xrefOffset))?.[1];
  if (!xref || /\/Prev\s+\d+|\/XRefStm\s+\d+/.test(xref)) throw new Error("PDF cross reference table is unsupported.");
  const xrefLines = xref.split(/\r?\n/).filter(Boolean);
  const objects: Array<{ number: number; generation: number; offset: number }> = [];
  for (let line = 0; line < xrefLines.length;) {
    const section = /^(\d+)\s+(\d+)$/.exec(xrefLines[line++]);
    if (!section) throw new Error("PDF cross reference table is malformed.");
    const first = Number(section[1]);
    const count = Number(section[2]);
    if (count < 0 || objects.length + count > 256) throw new Error("PDF object count exceeds the supported limit.");
    for (let index = 0; index < count; index++) {
      const entry = /^(\d{10})\s+(\d{5})\s+([nf])\s*$/.exec(xrefLines[line++] ?? "");
      if (!entry) throw new Error("PDF cross reference table entry is malformed.");
      if (entry[3] === "n") objects.push({ number: first + index, generation: Number(entry[2]), offset: Number(entry[1]) });
    }
  }
  objects.sort((a, b) => a.offset - b.offset);
  let totalExpanded = 0;
  for (const object of objects) {
    if (!new RegExp(`^${object.number}\\s+${object.generation}\\s+obj\\b`).test(text.slice(object.offset))) throw new Error("PDF object offset does not match its cross reference.");
    const endObject = text.indexOf("endobj", object.offset);
    if (endObject < 0) throw new Error("PDF object boundary is malformed.");
    const body = text.slice(object.offset, endObject);
    const streamStart = body.search(/stream\r?\n/);
    if (streamStart < 0) continue;
    const header = body.slice(0, streamStart);
    const length = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(header);
    if (!length || /\/DecodeParms\b/.test(header)) throw new Error("PDF stream dictionary is unsupported.");
    const compressedLength = Number(length[1]);
    if (compressedLength > 512 * 1024) throw new Error("PDF stream exceeds the supported size limit.");
    const marker = /stream\r?\n/.exec(body.slice(streamStart))!;
    const contentStart = object.offset + streamStart + marker.index + marker[0].length;
    const contentEnd = contentStart + compressedLength;
    if (contentEnd > bytes.length || !/^\r?\n?endstream/.test(text.slice(contentEnd))) throw new Error("PDF stream length does not match its boundary.");
    const filter = /\/Filter\s*(?:\/([A-Za-z0-9]+)|\[\s*\/([A-Za-z0-9]+)\s*\])/.exec(header);
    if (/\/Filter\b/.test(header) && (!filter || (filter[1] ?? filter[2]) !== "FlateDecode")) throw new Error("PDF filter is unsupported.");
    const compressed = bytes.subarray(contentStart, contentEnd);
    let expanded = 0;
    if (filter) {
      let failure: Error | null = null;
      const inflater = new Unzlib(chunk => {
        expanded += chunk.length;
        if (expanded > 512 * 1024 || expanded > compressedLength * 100) failure = new Error("PDF stream expansion exceeds the supported limit.");
      });
      try {
        for (let offset = 0; offset < compressed.length; offset += 8192) {
          inflater.push(compressed.subarray(offset, Math.min(offset + 8192, compressed.length)), offset + 8192 >= compressed.length);
          if (failure) throw failure;
        }
      } catch { throw failure ?? new Error("PDF compressed stream is malformed."); }
      if (failure) throw failure;
    } else expanded = compressedLength;
    totalExpanded += expanded;
    if (totalExpanded > 4 * 1024 * 1024) throw new Error("PDF expanded content exceeds the supported limit.");
  }
}

export async function extractPdfText(bytes: Uint8Array): Promise<string[][]> {
  validateStatementPdfEnvelope(bytes);
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const worker = new Worker(new URL("pdfjs-dist/legacy/build/pdf.worker.mjs", import.meta.url), { type: "module" });
  pdfjs.GlobalWorkerOptions.workerPort = worker;
  const task = pdfjs.getDocument({ data: bytes.slice(), stopAtErrors: true, useWasm: false,
    enableXfa: false, useWorkerFetch: false, disableFontFace: true, maxImageSize: 0, verbosity: 0 });
  try {
    const pdfDocument = await task.promise;
    if (pdfDocument.numPages < 1 || pdfDocument.numPages > STATEMENT_LIMITS.pdfPages) throw new Error("PDF page count exceeds the supported limit.");
    const lines: string[][] = [];
    let textBytes = 0;
    for (let pageNo = 1; pageNo <= pdfDocument.numPages; pageNo++) {
      const page = await pdfDocument.getPage(pageNo);
      const stream = page.streamTextContent({ includeMarkedContent: false });
      const reader = stream.getReader();
      let line: string[] = [];
      try {
        while (true) {
          const next = await reader.read();
          if (next.done) break;
          for (const item of next.value.items) {
            if (!("str" in item)) continue;
            textBytes += new TextEncoder().encode(item.str).length;
            if (textBytes > STATEMENT_LIMITS.pdfTextBytes || lines.length > 300) throw new Error("PDF extracted text exceeds the supported limit.");
            if (!item.str.trim()) continue;
            line.push(item.str);
            if (item.hasEOL) { lines.push([String(pageNo), ...line]); line = []; }
          }
        }
      } finally { reader.releaseLock(); }
      if (line.length) lines.push([String(pageNo), ...line]);
    }
    if (!lines.length) throw new Error("PDF has no selectable statement text. Export CSV or XLSX instead.");
    return lines;
  } finally {
    await task.destroy();
    worker.terminate();
    pdfjs.GlobalWorkerOptions.workerPort = null;
  }
}
