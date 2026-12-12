import type { ImportContextSource, ConfirmEntry, ConfirmLeg } from "../data/statementImportRepository.ts";
import type { StatementRow } from "./statementImport.ts";

export type ReviewDecision = "create" | "link" | "exclude" | "transfer";
export type ImportReviewRow = StatementRow & {
  decision: ReviewDecision;
  categoryId: string | null;
  note: string;
  transactionId: string | null;
  expectedRevision: string | null;
  distinctAck: boolean;
  transferPairId: string | null;
};
export type ImportReviewSource = {
  sourceNo: 1 | 2;
  accountId: string;
  format: "csv" | "xlsx" | "pdf";
  sheetIndex: number;
  fileSha256: string;
  start: string;
  endExclusive: string;
  mode: "verified" | "unverified";
  openingMinor: string | null;
  closingMinor: string | null;
  acknowledgeUnverified: boolean;
  rows: ImportReviewRow[];
  context: ImportContextSource | null;
};

const rowKey = (sourceNo: number, rowNo: number) => `${sourceNo}:${rowNo}`;
function legFor(source: ImportReviewSource, row: ImportReviewRow): ConfirmLeg {
  if (!row.bookingDate || !row.side || !row.amountMinor || !/^([1-9][0-9]{0,14})$/.test(row.amountMinor)
    || row.bookingDate < source.start || row.bookingDate >= source.endExclusive) {
    throw new Error(`Row ${row.rowNo} needs a valid date and positive amount within the reviewed statement period.`);
  }
  return { source_no: source.sourceNo, row_no: row.rowNo, booking_date: row.bookingDate, side: row.side, amount_minor: row.amountMinor };
}

export function buildConfirmEntries(sources: ImportReviewSource[]): { entries: ConfirmEntry[]; excludedBySource: Map<number, number> } {
  const allRows = new Map<string, { source: ImportReviewSource; row: ImportReviewRow }>();
  for (const source of sources) for (const row of source.rows) {
    const key = rowKey(source.sourceNo, row.rowNo);
    if (allRows.has(key)) throw new Error("Statement source row numbers must be unique.");
    allRows.set(key, { source, row });
  }
  const entries: ConfirmEntry[] = [];
  const excludedBySource = new Map(sources.map(source => [source.sourceNo, 0]));
  const paired = new Set<string>();
  const linked = new Map<string, { transactionId: string; expectedRevision: string; legs: ConfirmLeg[] }>();

  for (const source of sources) for (const row of source.rows) {
    const key = rowKey(source.sourceNo, row.rowNo);
    if (row.decision === "exclude") {
      excludedBySource.set(source.sourceNo, (excludedBySource.get(source.sourceNo) ?? 0) + 1);
      continue;
    }
    if (row.error) throw new Error(`Correct or exclude source row ${row.rowNo}: ${row.error}`);
    if (row.decision === "transfer") {
      if (!row.transferPairId) throw new Error(`Row ${row.rowNo} has no reviewed transfer pair.`);
      if (paired.has(key)) continue;
      const pair = sources.flatMap(other => other.rows.map(candidate => ({ source: other, row: candidate })))
        .filter(candidate => candidate.row.transferPairId === row.transferPairId && candidate.row.decision === "transfer");
      if (pair.length !== 2) throw new Error("A new transfer must pair exactly two reviewed statement rows.");
      const debit = pair.find(item => item.row.side === "debit");
      const credit = pair.find(item => item.row.side === "credit");
      if (!debit || !credit || debit.source.sourceNo === credit.source.sourceNo || debit.source.accountId === credit.source.accountId
        || debit.row.bookingDate !== credit.row.bookingDate || debit.row.amountMinor !== credit.row.amountMinor) {
        throw new Error("Transfer rows must have the same date and amount, opposite sides, and distinct accounts.");
      }
      const legs = [legFor(debit.source, debit.row), legFor(credit.source, credit.row)];
      entries.push({ action: "create", legs, distinct_ack: debit.row.distinctAck || credit.row.distinctAck });
      paired.add(rowKey(debit.source.sourceNo, debit.row.rowNo));
      paired.add(rowKey(credit.source.sourceNo, credit.row.rowNo));
      continue;
    }
    if (row.decision === "link") {
      if (!row.transactionId || !row.expectedRevision) throw new Error(`Choose a current Finance transaction for source row ${row.rowNo}.`);
      const existing = linked.get(row.transactionId);
      if (existing && existing.expectedRevision !== row.expectedRevision) throw new Error("Linked transaction revisions changed. Refresh Finance matches.");
      const value = existing ?? { transactionId: row.transactionId, expectedRevision: row.expectedRevision, legs: [] };
      value.legs.push(legFor(source, row));
      if (value.legs.length > 2) throw new Error("A Finance transaction cannot be linked to more than two statement legs.");
      linked.set(row.transactionId, value);
      continue;
    }
    if (row.decision === "create") {
      const leg = legFor(source, row);
      if (!row.categoryId) throw new Error(`Choose a Finance category for source row ${row.rowNo}.`);
      entries.push({ action: "create", legs: [leg], category_id: row.categoryId,
        ...(row.note.trim() ? { note: row.note.trim().slice(0, 500) } : {}), distinct_ack: row.distinctAck });
    }
  }

  for (const item of linked.values()) entries.push({ action: "link", legs: item.legs,
    transaction_id: item.transactionId, expected_revision: item.expectedRevision, distinct_ack: false });
  for (const source of sources) if (!entries.some(entry => entry.legs.some(leg => leg.source_no === source.sourceNo))) {
    throw new Error(`Statement ${source.sourceNo} needs at least one included transaction.`);
  }
  const movementCount = entries.reduce((count, entry) => count + entry.legs.length, 0)
    + [...excludedBySource.values()].reduce((sum, value) => sum + value, 0);
  if (movementCount > 250) throw new Error("An import can include at most 250 approved and excluded statement movements.");
  return { entries, excludedBySource };
}

function effect(row: ImportReviewRow): bigint {
  if (!row.side || !row.amountMinor || !/^\d+$/.test(row.amountMinor)) throw new Error("A reviewed row has no valid signed movement.");
  const amount = BigInt(row.amountMinor);
  return row.side === "credit" ? amount : -amount;
}

function runningAnchors(rows: ImportReviewRow[]) {
  const movements = rows;
  const balances = movements.filter(row => row.runningBalanceMinor !== null);
  if (!balances.length) return { complete: false, matches: true, opening: null as bigint | null, closing: null as bigint | null };
  if (balances.length !== movements.length || movements.some(row => !row.side || !row.amountMinor)) {
    return { complete: false, matches: true, opening: null, closing: null };
  }
  const check = (ordered: ImportReviewRow[]) => {
    const first = ordered[0]!;
    const opening = BigInt(first.runningBalanceMinor!) - effect(first);
    let previous = BigInt(first.runningBalanceMinor!);
    for (const row of ordered.slice(1)) {
      const balance = BigInt(row.runningBalanceMinor!);
      if (balance !== previous + effect(row)) return null;
      previous = balance;
    }
    return { opening, closing: previous };
  };
  const ordered = [...movements].sort((a, b) => a.rowNo - b.rowNo);
  const forward = check(ordered);
  const reverse = check([...ordered].reverse());
  const valid = forward ?? reverse;
  return valid ? { complete: true, matches: true, ...valid } : { complete: true, matches: false, opening: null, closing: null };
}

export function reconcileImportSource(source: ImportReviewSource, context: ImportContextSource) {
  const ledgerOpening = BigInt(context.ledger_opening_minor);
  const ledgerClosing = BigInt(context.ledger_closing_minor);
  let createdDelta = 0n;
  for (const row of source.rows) if (row.decision === "create" || row.decision === "transfer") createdDelta += effect(row);
  const projectedClosing = ledgerClosing + createdDelta;
  const running = runningAnchors(source.rows);
  const opening = source.openingMinor ?? running.opening?.toString() ?? null;
  const closing = source.closingMinor ?? running.closing?.toString() ?? null;
  const openingMatches = opening === null || BigInt(opening) === ledgerOpening;
  const closingMatches = closing === null || BigInt(closing) === projectedClosing;
  const linkedIds = new Set(source.rows.filter(row => row.decision === "link" && row.transactionId).map(row => row.transactionId));
  const missingPostedRows = context.legs.filter(leg => leg.status === "posted" && leg.booked_on >= source.start && leg.booked_on < source.endExclusive
    && !linkedIds.has(leg.id));
  const exclusions = source.rows.filter(row => row.decision === "exclude").length;
  const verifiedCoverage = exclusions === 0 && missingPostedRows.length === 0 && source.rows.every(row => !row.error);
  return { ledgerOpening, ledgerClosing, createdDelta, projectedClosing, opening, closing,
    openingMatches, closingMatches, runningBalancesComplete: running.complete, runningBalancesMatch: running.matches,
    verifiedCoverage, missingPostedRows, exclusions,
    reconciled: openingMatches && closingMatches && running.matches
      && (source.mode !== "verified" || opening !== null && closing !== null && verifiedCoverage) };
}

export function repeatedMovementKeys(sources: ImportReviewSource[]): Set<string> {
  const groups = new Map<string, string[]>();
  for (const source of sources) for (const row of source.rows) {
    if (!row.bookingDate || !row.side || !row.amountMinor) continue;
    const signature = `${source.accountId}|${row.bookingDate}|${row.side}|${row.amountMinor}`;
    const key = rowKey(source.sourceNo, row.rowNo);
    groups.set(signature, [...(groups.get(signature) ?? []), key]);
  }
  return new Set([...groups.values()].filter(group => group.length > 1).flat());
}
