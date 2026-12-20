import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import * as XLSX from "xlsx";
import {
  STATEMENT_LIMITS,
  STATEMENT_PICKER_TYPES,
  detectStatementFormat,
  detectDuplicateCandidates,
  findTransferCandidates,
  normalizeStatementRows,
  parseCsvStatement,
  parsePdfStatementPages,
  parseStatementAmount,
  parseStatementDate,
  parseXlsxStatement,
  reconcileStatement,
  validateStatementPdfEnvelope,
} from "../src/features/finance/domain/statementImport.ts";

const fixture = name => readFile(new URL(`../../../docs/test-fixtures/statement-import/${name}`, import.meta.url));
async function extractXlsx(bytes, sheetIndex) {
  const workbook = XLSX.read(bytes, { type: "array", cellDates: false, cellFormula: true, dense: false });
  const sheet = workbook.Sheets[workbook.SheetNames[sheetIndex - 1]];
  if (!sheet?.["!ref"]) throw new Error("empty worksheet");
  const range = XLSX.utils.decode_range(sheet["!ref"]);
  const rows = [];
  for (let r = range.s.r; r <= range.e.r; r++) {
    const row = [];
    for (let c = range.s.c; c <= range.e.c; c++) {
      const address = XLSX.utils.encode_cell({ r, c });
      const cell = sheet[address];
      row.push({ address, type: cell?.f ? "f" : cell?.t ?? "z", value: cell?.v == null ? "" : String(cell.v) });
    }
    rows.push(row);
  }
  return { sheetNames: workbook.SheetNames, date1904: Boolean(workbook.Workbook?.WBProps?.date1904), rows };
}

test("CSV record terminators preserve row numbers and do not consume the row limit", async () => {
  const parse = text => parseCsvStatement(new TextEncoder().encode(text));
  for (const newline of ["\n", "\r\n"]) {
    const body = ["Date,Amount", "", "2026-10-02,42"].join(newline);
    const parsed = await parse(body + newline);
    assert.deepEqual(parsed.rows, (await parse(body)).rows);
    assert.equal(parsed.rows.length, 3);
    assert.equal(parsed.rows[2][1], "42");
    const full = "Date,Amount" + newline + ("2026-10-02,42" + newline).repeat(STATEMENT_LIMITS.csvRows - 1);
    assert.equal((await parse(full)).rows.length, STATEMENT_LIMITS.csvRows);
    await assert.rejects(parse(full + "2026-10-03,43" + newline), /row, column or cell limit/);
  }
});

test("synthetic CSV parses and normalizes exact rupees to paise", async () => {
  const parsed = await parseCsvStatement(await fixture("inr-standard.csv"));
  assert.equal(parsed.rows.length, 5);
  const rows = normalizeStatementRows(parsed);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map(row => [row.bookingDate, row.side, row.amountMinor, row.error]), [
    ["2026-10-02", "credit", "8500000", null],
    ["2026-10-03", "debit", "125050", null],
    ["2026-10-04", "debit", "500000", null],
    ["2026-10-05", "credit", "25050", null],
  ]);
});

test("semicolon locale CSV requires explicit day-first and decimal-comma choices", async () => {
  const parsed = await parseCsvStatement(await fixture("inr-semicolon-locale.csv"));
  assert.equal(parsed.mapping.date, 0);
  const unresolved = normalizeStatementRows(parsed);
  assert.ok(unresolved.every(row => row.error));
  const rows = normalizeStatementRows({ ...parsed, dateOrder: "day-first", decimalOrder: "comma" });
  assert.deepEqual(rows.map(row => [row.bookingDate, row.side, row.amountMinor]), [
    ["2026-10-01", "credit", "5000000"],
    ["2026-10-02", "debit", "125050"],
    ["2026-10-03", "credit", "250000"],
  ]);
});

test("malformed CSV, ambiguous dates, and unsafe monetary rounding fail closed", async () => {
  await assert.rejects(parseCsvStatement(await fixture("malformed-quoted.csv")));
  assert.throws(() => parseStatementDate("03/04/2026", null), /Confirm whether numeric dates/);
  assert.equal(parseStatementDate("03/04/2026", "day-first"), "2026-04-03");
  assert.equal(parseStatementAmount("1,250.50", "dot"), 125050n);
  assert.throws(() => parseStatementAmount("1.005", "dot"), /Amount/);
  assert.equal(parseStatementAmount("₹ 1,23,456.78", "dot"), 12345678n);
  assert.equal(parseStatementAmount("(1.234,56) DR", "comma"), -123456n);
  assert.throws(() => parseStatementAmount("12,34.56", "dot"), /grouping/);
  assert.throws(() => parseStatementDate("2026", null), /supported four digit/);
  assert.equal(parseStatementDate("46296", null, false, true), "2026-10-01");
});

test("unrecognized CSV headers remain available for manual header and column mapping", async () => {
  const bytes = new TextEncoder().encode("Bank export\nBooked,Text,Out,In\n2026-10-02,Rent,100.00,\n");
  const parsed = await parseCsvStatement(bytes);
  assert.equal(parsed.mapping, null);
  const mapped = { ...parsed, mapping: { headerRow: 1, date: 0, description: 1, reference: null,
    debit: 2, credit: 3, amount: null, balance: null, currency: null } };
  assert.deepEqual(normalizeStatementRows(mapped).map(row => [row.rowNo, row.bookingDate, row.side, row.amountMinor]),
    [[1, "2026-10-02", "debit", "10000"]]);
});

test("synthetic XLSX validates its package and preserves numeric Excel dates", async () => {
  const parsed = await parseXlsxStatement(await fixture("statement-xlsx.xlsx"), 1, extractXlsx);
  assert.equal(parsed.rows.length, 5);
  const rows = normalizeStatementRows(parsed);
  assert.equal(rows.length, 4);
  assert.equal(rows[0].bookingDate, "2026-10-02");
  assert.equal(rows[0].amountMinor, "8500000");
  assert.ok(rows.every(row => row.error === null));
});

test("synthetic text PDF passes the supported envelope and duplicate/reconciliation checks stay exact", async () => {
  validateStatementPdfEnvelope(await fixture("statement-text.pdf"));
  const duplicates = detectDuplicateCandidates([
    { rowNo: 1, bookingDate: "2026-10-03", side: "debit", amountMinor: "125050" },
  ], [{ id: "existing", revision: "1", status: "posted", booked_on: "2026-10-04", side: "debit", amount_minor: "125050", kind: "expense" }]);
  assert.deepEqual(duplicates.get(1), ["existing"]);
  const reconciled = reconcileStatement({ openingMinor: 5000000n, existingLedgerOpeningMinor: 5000000n,
    existingLedgerClosingMinor: 5000000n, createdLegs: [{ side: "credit", amountMinor: 8500000n },
      { side: "debit", amountMinor: 125050n }, { side: "debit", amountMinor: 500000n }, { side: "credit", amountMinor: 25050n }],
    statementClosingMinor: 12900000n });
  assert.equal(reconciled.openingMatches, true);
  assert.equal(reconciled.closingMatches, true);
});

test("synthetic PDF positioned text lines map to the same normalized movements", async () => {
  const raw = (await parseCsvStatement(await fixture("inr-standard.csv"))).rows;
  const pages = [{ page: 1, items: raw.map((cells, index) => ({ text: cells.join(" | "), x: 20, y: 700 - index * 18, end: true })) }];
  const parsed = parsePdfStatementPages(pages);
  assert.equal(parsed.rows.length, 5);
  const rows = normalizeStatementRows(parsed);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map(row => [row.bookingDate, row.side, row.amountMinor]), [
    ["2026-10-02", "credit", "8500000"], ["2026-10-03", "debit", "125050"],
    ["2026-10-04", "debit", "500000"], ["2026-10-05", "credit", "25050"],
  ]);
});

test("pinned PDF.js runtime extracts the actual synthetic text PDF fixture", async () => {
  const task = pdfjs.getDocument({ data: new Uint8Array(await fixture("statement-text.pdf")),
    disableWorker: true, stopAtErrors: true, useWasm: false });
  try {
    const document = await task.promise;
    assert.equal(document.numPages, 1);
    const page = await document.getPage(1);
    const content = await page.getTextContent();
    const text = content.items.map(item => "str" in item ? item.str : "").join("\n");
    assert.match(text, /Synthetic Payroll, Test Division/);
    assert.match(text, /SYN-1004/);
  } finally { await task.destroy(); }
});

test("transfer pairing keeps account and row identity separate across two source statements", () => {
  const paired = findTransferCandidates([
    { sourceNo: 1, accountId: "account-a", rows: [{ rowNo: 1, bookingDate: "2026-10-02", side: "debit", amountMinor: "275000" }] },
    { sourceNo: 2, accountId: "account-b", rows: [{ rowNo: 1, bookingDate: "2026-10-02", side: "credit", amountMinor: "275000" }] },
  ]);
  assert.deepEqual(paired, [{ debitSource: 1, debitRow: 1, creditSource: 2, creditRow: 1,
    fromAccount: "account-a", toAccount: "account-b", amountMinor: "275000" }]);
});

test("XLSX package checksum mismatches are rejected before SheetJS parses the workbook", async () => {
  const bytes = new Uint8Array(await fixture("statement-xlsx.xlsx"));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let found = false;
  for (let offset = 0; offset < bytes.length - 46; offset++) {
    if (view.getUint32(offset, true) === 0x02014b50) {
      view.setUint32(offset + 16, view.getUint32(offset + 16, true) ^ 1, true);
      found = true;
      break;
    }
  }
  assert.equal(found, true);
  await assert.rejects(parseXlsxStatement(bytes, 1, extractXlsx), /disagree|checksum/);
});

test("Android CSV aliases are selectable without relaxing file validation", () => {
  assert.deepEqual(STATEMENT_PICKER_TYPES.filter(type => type.startsWith("text/")), [
    "text/csv", "text/comma-separated-values",
  ]);
  assert.ok(!STATEMENT_PICKER_TYPES.some(type => type.includes("*")));
  const bytes = new TextEncoder().encode("Date,Amount\n2026-01-01,1.00");
  assert.equal(detectStatementFormat(bytes, "sample.CSV"), "csv");
  assert.throws(() => detectStatementFormat(bytes, "sample.txt"));
  assert.throws(() => detectStatementFormat(new TextEncoder().encode("%PDF-1.7"), "sample.csv"));
  assert.throws(() => detectStatementFormat(Uint8Array.of(80,75,3,4), "sample.csv"));
});
