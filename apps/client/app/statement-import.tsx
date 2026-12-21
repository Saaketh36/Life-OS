import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, AppState, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { router } from "expo-router";
import * as DocumentPicker from "expo-document-picker";
import { File as LocalFile } from "expo-file-system";
import * as Crypto from "expo-crypto";
import { sha256 } from "@noble/hashes/sha2.js";
import { AuthBoundary, useAuthOwner } from "@/features/auth/AuthBoundary";
import { StatementPdfWorker, type StatementPdfWorkerHandle } from "@/features/finance/components/StatementPdfWorker";
import { loadExpenseClassifierProfile } from "@/features/finance/data/expenseClassifierProfile";
import { confirmFinanceImport, getFinanceImportBatch, getFinanceImportContext, listFinanceImportBatches,
  clearPendingImport, loadPendingImport, rollbackFinanceImport, type ConfirmImportRequest, type ImportContext, type ImportHistoryItem,
  type ImportReceipt, type PendingImport, StatementImportError } from "@/features/finance/data/statementImportRepository";
import { loadFinance, loadFinanceChoices } from "@/features/finance/data/financeRepository";
import { buildConfirmEntries, reconcileImportSource, repeatedMovementKeys, type ImportReviewRow, type ImportReviewSource } from "@/features/finance/domain/statementImportReview";
import { detectDuplicateCandidates, detectStatementFormat, normalizeStatementRows, parseCsvStatement, parsePdfStatementPages,
  parseStatementAmount, parseStatementDate, parseXlsxStatement, suggestColumnMapping, validateStatementPdfEnvelope,
  STATEMENT_PICKER_TYPES, STATEMENT_LIMITS, type ColumnMapping, type ParsedStatement, type StatementFormat, type StatementRow } from "@/features/finance/domain/statementImport";
import { suggestExpenseCategory } from "@/features/finance/domain/expenseClassification";
import { parseRupeesToPaise } from "@/features/finance/domain/money";
import type { Account, Category } from "@/features/finance/data/financeContract";
import { ActionButton, AppText, Card } from "@/shared/components/Primitives";
import { colors } from "@/shared/theme/tokens";

type ReviewRow = ImportReviewRow & { dateInput: string; amountInput: string; suggestionId: string | null; suggestionName: string | null };
type SourceDraft = Omit<ImportReviewSource, "rows"> & { fileName: string; statement: ParsedStatement; rows: ReviewRow[]; openingInput: string; closingInput: string; anchorError: string; periodInferred: boolean };
type CategoryChoice = Pick<Category, "id" | "name" | "kind" | "archived_at">;
type ColumnField = "date" | "description" | "reference" | "amount" | "debit" | "credit" | "balance" | "currency";

const MAX_BY_FORMAT = { csv: STATEMENT_LIMITS.csvBytes, xlsx: STATEMENT_LIMITS.xlsxBytes, pdf: STATEMENT_LIMITS.pdfBytes };
const MAPPING_FIELDS: Array<{ field: ColumnField; label: string }> = [
  { field: "date", label: "Date" }, { field: "description", label: "Description" }, { field: "reference", label: "Reference" },
  { field: "amount", label: "Signed amount" }, { field: "debit", label: "Debit" }, { field: "credit", label: "Credit" },
  { field: "balance", label: "Running balance" }, { field: "currency", label: "Currency" },
];
const emptyMapping = (headerRow: number): ColumnMapping => ({ headerRow, date: null, description: null, reference: null,
  debit: null, credit: null, amount: null, balance: null, currency: null });

export default function StatementImportRoute() { return <AuthBoundary><StatementImport /></AuthBoundary>; }

function StatementImport() {
  const owner = useAuthOwner();
  const pdfWorker = useRef<StatementPdfWorkerHandle>(null);
  const fileBytes = useRef(new Map<number, Uint8Array>());
  const submitting = useRef(false);
  const [restoring, setRestoring] = useState(true);
  const [storageFailed, setStorageFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Discard late reads after unmount or background, including a completed worker job.
  const reviewGeneration = useRef(0);
  const pickerActive = useRef(false);
  const frozenConfirm = useRef<{ operationId: string; request: ConfirmImportRequest } | null>(null);
  const [sources, setSources] = useState<SourceDraft[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<CategoryChoice[]>([]);
  const [classifier, setClassifier] = useState<{ merchantMappings: Array<{ merchant: string; categoryId: string }>;
    keywordRules: Array<{ phrase: string; categoryId: string }>; labeledExamples: Array<{ description: string; categoryId: string }> } | null>(null);
  const [context, setContext] = useState<ImportContext | null>(null);
  const [history, setHistory] = useState<ImportHistoryItem[]>([]);
  const [selectedBatch, setSelectedBatch] = useState<string | null>(null);
  const [batchDetail, setBatchDetail] = useState<Awaited<ReturnType<typeof getFinanceImportBatch>> | null>(null);
  const [pending, setPending] = useState<PendingImport | null>(null);
  const [pendingMessage, setPendingMessage] = useState("");
  const [receipt, setReceipt] = useState<ImportReceipt | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState("");
  const [rollbackReview, setRollbackReview] = useState<string | null>(null);

  const refreshHistory = useCallback(async () => {
    if (!owner) return;
    try { setHistory(await listFinanceImportBatches(owner)); }
    catch { setError("Import history is unavailable. Finance transactions remain unchanged."); }
  }, [owner]);

  useEffect(() => {
    let active = true;
    if (!owner) return;
    void Promise.all([loadFinanceChoices(), loadExpenseClassifierProfile(owner).catch(() => null), listFinanceImportBatches(owner).catch(() => [])])
      .then(([choices, profile, batches]) => {
        if (!active) return;
        const liveAccounts = (choices.accounts ?? []).filter(account => !account.archived_at && (account.currency ?? "INR").toUpperCase() === "INR");
        setAccounts(liveAccounts);
        setCategories(choices.categories ?? []);
        setClassifier(profile);
        setHistory(batches);
      }).catch(() => { if (active) setError("Finance accounts and categories are unavailable. Retry after Finance loads."); });
    return () => { active = false; };
  }, [owner]);

  useEffect(() => {
    if (!owner) return;
    let active = true;
    setRestoring(true);
    setStorageFailed(false);
    void loadPendingImport(owner).then(saved => {
      if (!active || !saved) return;
      setPending(saved);
      setPendingMessage("Checking the previous request status. Do not start another import until its result is known.");
      return getFinanceImportBatch(owner, saved.batchId).then(async detail => {
        if (!active) return;
        if (saved.command === "confirm" || detail.state === "rolled_back" && detail.rollback_operation_id === saved.operationId) {
          setReceipt(detail); setPending(null); setPendingMessage("");
          await clearPendingImport(owner).catch(() => { if (active) setStorageFailed(true); });
        } else {
          setPendingMessage("A prior rollback is still unresolved. Retry that same rollback request or check its receipt before editing Finance.");
        }
      }).catch(() => {
        if (active) setPendingMessage("The prior request has no visible receipt yet. Its outcome is still unknown; refresh status before starting another import.");
      });
    }).catch(() => { if (active) setStorageFailed(true); })
      .finally(() => { if (active) setRestoring(false); });
    return () => { active = false; };
  }, [owner, attempt]);

  useEffect(() => () => {
    reviewGeneration.current++;
    for (const bytes of fileBytes.current.values()) bytes.fill(0);
    fileBytes.current.clear();
  }, []);

  useEffect(() => {
    const listener = AppState.addEventListener("change", state => {
      if (state !== "active" && !pickerActive.current) {
        reviewGeneration.current++;
        for (const bytes of fileBytes.current.values()) bytes.fill(0);
        fileBytes.current.clear();
        setSources([]); setContext(null); frozenConfirm.current = null;
        setError("Statement review was cleared when LifeOS went to the background. Select the files again to continue.");
      }
    });
    return () => listener.remove();
  }, []);

  const activeSources = useMemo(() => sources.filter(source => source.accountId && source.fileSha256), [sources]);
  const repeatedKeys = useMemo(() => repeatedMovementKeys(sources), [sources]);
  const transferSuggestions = useMemo(() => {
    if (sources.length < 2) return [];
    const candidates: Array<{ debitSource: number; debitRow: number; creditSource: number; creditRow: number;
      fromAccount: string; toAccount: string; amountMinor: string }> = [];
    for (const debitSource of sources) for (const creditSource of sources) {
      if (debitSource.sourceNo === creditSource.sourceNo || debitSource.accountId === creditSource.accountId) continue;
      for (const debit of debitSource.rows) for (const credit of creditSource.rows) {
        if (debit.side === "debit" && credit.side === "credit" && debit.decision !== "transfer" && credit.decision !== "transfer"
          && debit.bookingDate === credit.bookingDate
          && debit.amountMinor && debit.amountMinor === credit.amountMinor && !debit.error && !credit.error
          && debit.decision !== "link" && credit.decision !== "link") {
          candidates.push({ debitSource: debitSource.sourceNo, debitRow: debit.rowNo, creditSource: creditSource.sourceNo,
            creditRow: credit.rowNo, fromAccount: debitSource.accountId, toAccount: creditSource.accountId, amountMinor: debit.amountMinor });
        }
      }
    }
    return candidates;
  }, [sources]);

  function setSource(sourceNo: number, update: Partial<SourceDraft>, invalidate = true) {
    setSources(current => current.map(source => source.sourceNo === sourceNo ? { ...source, ...update } : source));
    if (invalidate) setContext(null);
  }

  function reviewRows(statement: ParsedStatement, previous?: ReviewRow[]): ReviewRow[] {
    if (!statement.mapping) return [];
    let base: StatementRow[];
    try { base = normalizeStatementRows(statement); } catch { return []; }
    return base.map(row => {
      const old = previous?.find(item => item.rowNo === row.rowNo);
      const amountInput = row.amountMinor ? minorInput(row.amountMinor) : old?.amountInput ?? row.raw[statement.mapping?.amount ?? -1] ?? "";
      let suggestionId: string | null = null; let suggestionName: string | null = null;
      if (row.side === "debit" && classifier) {
        const result = suggestExpenseCategory({ description: row.description,
          categories: categories.map(category => ({ id: category.id, name: category.name, kind: category.kind, archived: !!category.archived_at })),
          ...classifier });
        suggestionId = result.categoryId; suggestionName = result.categoryName;
      }
      return { ...row, decision: old?.decision ?? "create", categoryId: old?.categoryId ?? null, note: old?.note ?? "",
        transactionId: old?.transactionId ?? null, expectedRevision: old?.expectedRevision ?? null,
        distinctAck: old?.distinctAck ?? false, transferPairId: old?.transferPairId ?? null,
        dateInput: old?.dateInput ?? row.bookingDate ?? row.raw[statement.mapping?.date ?? -1] ?? "",
        amountInput, suggestionId, suggestionName };
    });
  }

  function parseWorkbook(bytes: Uint8Array, sheetIndex: number) {
    const worker = pdfWorker.current;
    if (!worker) throw new Error("The offline workbook parser is unavailable. Retry after the local parser worker loads.");
    return parseXlsxStatement(bytes, sheetIndex, (source, selectedSheet) => worker.parseXlsx(source, selectedSheet));
  }

  async function readBoundedAsset(asset: DocumentPicker.DocumentPickerAsset, maximum: number): Promise<Uint8Array> {
    if (asset.size !== undefined && (!Number.isSafeInteger(asset.size) || asset.size < 1 || asset.size > maximum)) {
      throw new Error("The selected statement is empty or exceeds its format's local size limit.");
    }
    const stream = asset.file?.stream() ?? new LocalFile(asset.uri).stream();
    const reader = stream.getReader(); const chunks: Uint8Array[] = []; let total = 0;
    try {
      while (true) {
        const item = await reader.read();
        if (item.done) break;
        total += item.value.byteLength;
        if (total > maximum) { await reader.cancel(); throw new Error("The selected statement exceeds its local size limit."); }
        chunks.push(item.value);
      }
    } finally { reader.releaseLock(); }
    if (!total) throw new Error("The selected statement is empty.");
    const bytes = new Uint8Array(total); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    return bytes;
  }

  async function pickSource(sourceNo: 1 | 2) {
    if (busy || pending) return;
    setBusy(true); setBusyLabel("Opening local file picker…"); setError(""); setReceipt(null);
    const generation = reviewGeneration.current;
    pickerActive.current = true;
    let asset: DocumentPicker.DocumentPickerAsset | undefined;
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: [...STATEMENT_PICKER_TYPES],
        copyToCacheDirectory: true, multiple: false, base64: false });
      if (!result.canceled && result.assets[0]) asset = result.assets[0];
    } catch { setError("The file picker could not open. Retry or choose a local CSV, XLSX, or supported text PDF."); }
    finally { pickerActive.current = false; }
    if (!asset) { setBusy(false); setBusyLabel(""); return; }
    let bytes: Uint8Array | null = null;
    try {
      if (generation !== reviewGeneration.current) return;
      const ext = asset.name.toLowerCase().split(".").pop();
      const maximum = ext === "csv" ? MAX_BY_FORMAT.csv : ext === "xlsx" ? MAX_BY_FORMAT.xlsx : ext === "pdf" ? MAX_BY_FORMAT.pdf : 0;
      if (!maximum) throw new Error("Choose a .csv, .xlsx, or selectable-text .pdf statement.");
      bytes = await readBoundedAsset(asset, maximum);
      if (generation !== reviewGeneration.current) return;
      const format = detectStatementFormat(bytes, asset.name);
      setBusyLabel(format === "pdf" ? "Checking the local PDF statement…" : format === "xlsx" ? "Validating the workbook locally…" : "Reading CSV locally…");
      const digest = hex(sha256(bytes));
      let statement: ParsedStatement;
      if (format === "csv") statement = await parseCsvStatement(bytes);
      else if (format === "xlsx") statement = await parseWorkbook(bytes, 1);
      else {
        validateStatementPdfEnvelope(bytes);
        const pages = await pdfWorker.current?.parse(bytes);
        if (!pages) throw new Error("The offline PDF worker is unavailable. Export the statement to CSV or XLSX and retry.");
        statement = parsePdfStatementPages(pages);
      }
      if (generation !== reviewGeneration.current) return;
      const normalized = reviewRows(statement);
      const dates = normalized.map(row => row.bookingDate).filter((value): value is string => !!value).sort();
      const first = dates[0] ?? ""; const last = dates.at(-1) ?? "";
      const sourceAccount = accounts.find(account => !account.archived_at && (account.currency ?? "INR").toUpperCase() === "INR")?.id ?? "";
      const previous = sources.find(source => source.sourceNo === sourceNo);
      const source: SourceDraft = { sourceNo, accountId: previous?.accountId || sourceAccount, format, sheetIndex: format === "xlsx" ? 1 : 0,
        fileSha256: digest, start: first, endExclusive: last ? addDay(last) : "", mode: "unverified", openingMinor: null, closingMinor: null,
        acknowledgeUnverified: false, rows: normalized, context: null, fileName: asset.name, statement, openingInput: "", closingInput: "", anchorError: "", periodInferred: true };
      fileBytes.current.get(sourceNo)?.fill(0);
      fileBytes.current.delete(sourceNo);
      if (format === "xlsx") fileBytes.current.set(sourceNo, bytes.slice());
      setSources(current => [...current.filter(item => item.sourceNo !== sourceNo), source].sort((a, b) => a.sourceNo - b.sourceNo));
      setContext(null);
    } catch (cause) {
      if (generation === reviewGeneration.current) setError(cause instanceof Error ? cause.message : "Statement could not be read. Try a supported CSV, XLSX, or text PDF.");
    } finally {
      bytes?.fill(0);
      if (asset && !asset.file && asset.uri.startsWith("file://")) { try { new LocalFile(asset.uri).delete(); } catch { /* best-effort picker cache cleanup */ } }
      setBusy(false); setBusyLabel("");
    }
  }

  async function changeSheet(source: SourceDraft, sheetIndex: number) {
    const generation = reviewGeneration.current;
    const bytes = fileBytes.current.get(source.sourceNo);
    if (!bytes) { setError("The workbook bytes were released. Select the XLSX again to change worksheets."); return; }
    setBusy(true); setBusyLabel("Reading the selected worksheet locally…"); setError("");
    try {
      const statement = await parseWorkbook(bytes, sheetIndex);
      if (generation !== reviewGeneration.current) return;
      const rows = reviewRows(statement); const dates = rows.map(row => row.bookingDate).filter((value): value is string => !!value).sort();
      setSource(source.sourceNo, { sheetIndex, statement, rows, start: dates[0] ?? "", endExclusive: dates.length ? addDay(dates.at(-1)!) : "",
        openingMinor: null, closingMinor: null, openingInput: "", closingInput: "", periodInferred: true });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The worksheet could not be read."); }
    finally { setBusy(false); setBusyLabel(""); }
  }

  function setMapping(source: SourceDraft, field: ColumnField, column: number | null) {
    const mapping = { ...(source.statement.mapping ?? emptyMapping(0)), [field]: column } as ColumnMapping;
    if (field === "amount" && column !== null) { mapping.debit = null; mapping.credit = null; }
    if ((field === "debit" || field === "credit") && column !== null) mapping.amount = null;
    const statement = { ...source.statement, mapping };
    updateStatement(source, statement);
  }

  function setHeader(source: SourceDraft, headerRow: number) {
    let mapping: ColumnMapping;
    try { mapping = suggestColumnMapping(source.statement.rows, headerRow); }
    catch { mapping = emptyMapping(headerRow); }
    const statement = { ...source.statement, mapping };
    updateStatement(source, statement);
  }

  function updateStatement(source: SourceDraft, statement: ParsedStatement) {
    const rows = reviewRows(statement);
    const dates = rows.map(row => row.bookingDate).filter((value): value is string => !!value).sort();
    const range = source.periodInferred ? { start: dates[0] ?? "", endExclusive: dates.length ? addDay(dates.at(-1)!) : "" } : {};
    setSource(source.sourceNo, { statement, rows, ...range, openingMinor: null, closingMinor: null, openingInput: "", closingInput: "" });
  }

  function changeAccount(source: SourceDraft, accountId: string) {
    setSources(current => current.map(item => ({ ...item, accountId: item.sourceNo === source.sourceNo ? accountId : item.accountId,
      rows: item.rows.map(row => ({ ...row, decision: "create", transferPairId: null, transactionId: null,
        expectedRevision: null, distinctAck: false, categoryId: null })) })));
    setContext(null);
  }

  function updateRow(sourceNo: number, rowNo: number, patch: Partial<ReviewRow>, invalidate = true) {
    setSources(current => {
      const selected = current.find(source => source.sourceNo === sourceNo)?.rows.find(row => row.rowNo === rowNo);
      const changedMovement = "bookingDate" in patch || "amountMinor" in patch || "side" in patch || "description" in patch
        || "decision" in patch && patch.decision !== "transfer";
      const clearPair = changedMovement ? selected?.transferPairId : null;
      return current.map(source => ({ ...source, rows: source.rows.map<ReviewRow>(row => {
        let next = row;
        if (clearPair && row.transferPairId === clearPair) next = { ...row, decision: "create", transferPairId: null,
          transactionId: null, expectedRevision: null, distinctAck: false };
        if (source.sourceNo === sourceNo && row.rowNo === rowNo) next = { ...next, ...patch };
        return next;
      }) }));
    });
    if (invalidate) setContext(null);
  }

  function correctDate(source: SourceDraft, row: ReviewRow, value: string) {
    let bookingDate: string | null = null; let error: string | null = null;
    try { bookingDate = parseStatementDate(value, source.statement.dateOrder, source.statement.excelDate1904, source.format === "xlsx"); }
    catch (cause) { error = cause instanceof Error ? cause.message : "Enter a valid date."; }
    if (!error && (!row.amountMinor || !row.side)) error = "Enter a valid transaction amount.";
    if (!error && !row.description.trim()) error = "Description is required.";
    if (!error && row.error?.includes("INR")) error = row.error;
    updateRow(source.sourceNo, row.rowNo, { dateInput: value, bookingDate, error, decision: "create", transactionId: null,
      expectedRevision: null, transferPairId: null, distinctAck: false }, true);
  }

  function correctAmount(source: SourceDraft, row: ReviewRow, value: string) {
    let amountMinor: string | null = null; let error: string | null = null;
    try {
      const signed = parseStatementAmount(value, source.statement.decimalOrder);
      if (signed === 0n) throw new Error("Zero transactions cannot be imported.");
      amountMinor = (signed < 0n ? -signed : signed).toString();
      if (BigInt(amountMinor) > 100_000_000_000_000n) throw new Error("Amount exceeds the Finance transaction limit.");
      const side = signed < 0n ? "debit" : row.side ?? "credit";
      const message = !row.bookingDate ? "Enter a valid booking date." : !row.description.trim() ? "Description is required." : row.error?.includes("INR") ? row.error : null;
      updateRow(source.sourceNo, row.rowNo, { amountInput: value, amountMinor, side, error: message,
        categoryId: side === row.side ? row.categoryId : null, decision: "create", transactionId: null,
        expectedRevision: null, transferPairId: null, distinctAck: false }, true);
      return;
    } catch (cause) { error = cause instanceof Error ? cause.message : "Enter a valid exact INR amount."; }
    updateRow(source.sourceNo, row.rowNo, { amountInput: value, amountMinor: null, error }, true);
  }

  async function refreshReviewContext() {
    if (!owner || pending) return;
    const generation = reviewGeneration.current;
    setBusy(true); setBusyLabel("Refreshing account balances and duplicate matches…"); setError(""); setContext(null);
    try {
      if (!sources.length || sources.length > 2) throw new Error("Choose one or two statements before reviewing Finance matches.");
      const request = sources.map(source => {
        if (!source.accountId || !source.fileSha256 || !/^\d{4}-\d{2}-\d{2}$/.test(source.start)
          || !/^\d{4}-\d{2}-\d{2}$/.test(source.endExclusive) || source.endExclusive <= source.start) {
          throw new Error(`Statement ${source.sourceNo} needs an INR account and a valid half-open date range.`);
        }
        const duration = (Date.parse(`${source.endExclusive}T00:00:00Z`) - Date.parse(`${source.start}T00:00:00Z`)) / 86_400_000;
        if (!Number.isInteger(duration) || duration < 1 || duration > 366) throw new Error("Statement ranges must contain 1–366 calendar days.");
        return { source_no: source.sourceNo, account_id: source.accountId, format: source.format, sheet_index: source.sheetIndex,
          file_sha256: source.fileSha256, start: source.start, end_exclusive: source.endExclusive } as const;
      });
      if (new Set(request.map(item => item.account_id)).size !== request.length) throw new Error("Choose a different owned account for each statement.");
      const value = await getFinanceImportContext(owner, request);
      if (generation !== reviewGeneration.current) return;
      setContext(value);
      if (value.sources.some(item => item.existing_batch_id)) setError("A selected statement is already covered by a live import. Review Import history and its guarded rollback before retrying.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Finance review context could not be refreshed."); }
    finally { setBusy(false); setBusyLabel(""); }
  }

  function importSources(): ImportReviewSource[] {
    if (!context) throw new Error("Refresh account balances and duplicate matches before confirming.");
    const now = todayInZone(context.snapshot.reporting_timezone);
    const adapted = sources.map(source => {
      const localContext = context.sources.find(item => item.source_no === source.sourceNo);
      if (!localContext) throw new Error("Finance review context is missing a selected statement.");
      if (source.accountId !== localContext.account_id) throw new Error("The selected account changed. Refresh Finance matches.");
      if (localContext.opened_on > source.start) throw new Error("Statement activity begins before the account was opened. Resolve the opening balance in Finance first.");
      if (source.rows.some(row => row.bookingDate && row.bookingDate > now && row.decision !== "exclude")) {
        throw new Error("Future-dated statement rows are not supported. Correct the date or exclude the row in unverified mode.");
      }
      const duplicateGroups = repeatedKeys;
      for (const row of source.rows) {
        const hasCandidate = localContext.legs.some(leg => leg.status === "posted" && leg.side === row.side
          && leg.amount_minor === row.amountMinor && Math.abs(Date.parse(`${leg.booked_on}T00:00:00Z`) - Date.parse(`${row.bookingDate}T00:00:00Z`)) <= 86_400_000);
        const repeated = duplicateGroups.has(`${source.sourceNo}:${row.rowNo}`);
        if ((row.decision === "create" || row.decision === "transfer") && (hasCandidate || repeated) && !row.distinctAck) {
          throw new Error(`Review the possible duplicate for statement ${source.sourceNo}, row ${row.rowNo}; link it or explicitly confirm it is a distinct payment.`);
        }
      }
      return { ...source, context: localContext };
    });
    return adapted;
  }

  function buildRequest(): ConfirmImportRequest {
    const reviewed = importSources();
    const built = buildConfirmEntries(reviewed);
    const outgoingSources = reviewed.map(source => {
      const ctx = source.context!;
      const reconciliation = reconcileImportSource(source, ctx);
      if (!reconciliation.reconciled) throw new Error(`Statement ${source.sourceNo} does not reconcile. Review anchors, every running balance, duplicates, exclusions and account coverage.`);
      if (source.mode === "verified" && (reconciliation.exclusions !== 0 || !reconciliation.opening || !reconciliation.closing)) {
        throw new Error(`Verified statement ${source.sourceNo} needs both proven anchors, complete posted-transaction coverage and zero exclusions.`);
      }
      if (source.mode === "unverified" && !source.acknowledgeUnverified) throw new Error(`Acknowledge that statement ${source.sourceNo} is imported as unreconciled.`);
      return { source_no: source.sourceNo, account_id: source.accountId, format: source.format, sheet_index: source.sheetIndex,
        file_sha256: source.fileSha256, start: source.start, end_exclusive: source.endExclusive, mode: source.mode,
        opening_minor: reconciliation.opening, closing_minor: reconciliation.closing,
        acknowledge_unverified: source.mode === "unverified" && source.acknowledgeUnverified,
        excluded_count: built.excludedBySource.get(source.sourceNo) ?? 0 };
    });
    if (outgoingSources.some(source => source.mode === "verified" && source.excluded_count)) throw new Error("Verified imports cannot exclude rows.");
    return { version: 1, snapshot: context!.snapshot, sources: outgoingSources, entries: built.entries };
  }

  function clearReview() {
    frozenConfirm.current = null;
    setSources([]);
    setContext(null);
    for (const bytes of fileBytes.current.values()) bytes.fill(0);
    fileBytes.current.clear();
  }

  async function confirmRequest(operationId: string, request: ConfirmImportRequest) {
    if (!owner) return;
    setBusy(true); setBusyLabel("Confirming the reviewed transaction batch atomically…"); setError("");
    try {
      const value = await confirmFinanceImport(owner, operationId, request);
      setReceipt(value); setPending(null); setPendingMessage(""); clearReview();
      await Promise.all([refreshHistory(), loadFinance().catch(() => null)]);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "The batch could not be confirmed.";
      setError(message);
      if (cause instanceof StatementImportError && cause.uncertain) {
        setPending({ owner, command: "confirm", operationId, batchId: operationId });
        setPendingMessage("The outcome is unknown. Retry this exact frozen request or check Import history; do not create a new operation ID.");
      } else { frozenConfirm.current = null; setPending(null); setPendingMessage(""); }
    } finally { setBusy(false); setBusyLabel(""); }
  }

  async function onConfirm() {
    if (!owner || submitting.current || busy || restoring || storageFailed) return;
    submitting.current = true;
    try {
      if (pending) {
        const frozen = frozenConfirm.current;
        if (pending.owner === owner && pending.command === "confirm" && frozen?.operationId === pending.operationId) {
          await confirmRequest(frozen.operationId, frozen.request);
        }
        return;
      }
      const request = buildRequest();
      const operationId = Crypto.randomUUID();
      frozenConfirm.current = { operationId, request };
      await confirmRequest(operationId, request);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Review the import before confirming."); }
    finally { submitting.current = false; }
  }

  async function retryPendingStatus() {
    if (!owner || !pending || submitting.current || busy) return;
    submitting.current = true;
    setBusy(true); setBusyLabel("Checking the original import receipt…"); setError("");
    try {
      const detail = await getFinanceImportBatch(owner, pending.batchId);
      if (pending.command === "confirm" || detail.state === "rolled_back" && detail.rollback_operation_id === pending.operationId) {
        await clearPendingImport(owner);
        if (pending.command === "confirm") clearReview();
        else setRollbackReview(null);
        setReceipt(detail); setPending(null); setPendingMessage("");
        await Promise.all([refreshHistory(), loadFinance().catch(() => null)]);
      } else setPendingMessage("The original rollback is unconfirmed. Retry the same rollback or check again.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The request status is still unknown."); }
    finally { submitting.current = false; setBusy(false); setBusyLabel(""); }
  }

  async function onRollback(batchId: string) {
    if (!owner || busy || submitting.current || restoring || storageFailed || pending && !(pending.command === "rollback" && pending.batchId === batchId)) return;
    const existingPending = pending;
    const operationId = existingPending?.command === "rollback" && existingPending.batchId === batchId ? existingPending.operationId : Crypto.randomUUID();
    submitting.current = true;
    setBusy(true); setBusyLabel("Requesting guarded atomic rollback…"); setError("");
    try {
      const result = await rollbackFinanceImport(owner, operationId, batchId);
      setReceipt(result); setPending(null); setPendingMessage(""); setRollbackReview(null);
      await Promise.all([refreshHistory(), loadFinance().catch(() => null)]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The batch could not be rolled back.");
      if (cause instanceof StatementImportError && cause.uncertain) {
        setPending({ owner, command: "rollback", operationId, batchId });
        setPendingMessage("Rollback outcome is unknown. Retry the same operation ID or inspect the batch receipt.");
      } else { setPending(null); setPendingMessage(""); }
    } finally { submitting.current = false; setBusy(false); setBusyLabel(""); }
  }

  function markTransfer(candidate: typeof transferSuggestions[number]) {
    const pairId = `${candidate.debitSource}:${candidate.debitRow}:${candidate.creditSource}:${candidate.creditRow}`;
    setSources(current => current.map(source => ({ ...source, rows: source.rows.map<ReviewRow>(row => {
      if (source.sourceNo === candidate.debitSource && row.rowNo === candidate.debitRow
        || source.sourceNo === candidate.creditSource && row.rowNo === candidate.creditRow) {
        return { ...row, decision: "transfer", transferPairId: pairId, categoryId: null, transactionId: null, expectedRevision: null, error: null };
      }
      return row;
    }) })));
    setContext(null);
  }

  function unpair(pairId: string) {
    setSources(current => current.map(source => ({ ...source, rows: source.rows.map<ReviewRow>(row => row.transferPairId === pairId
      ? { ...row, decision: "create", transferPairId: null, error: null } : row) })));
    setContext(null);
  }

  if (restoring || storageFailed) return <View style={styles.page}>
    <ActionButton secondary label="Back to Finance" onPress={() => router.canGoBack() ? router.back() : router.replace("/finance")} />
    <AppText accessibilityRole="header" style={styles.title}>Import statement</AppText>
    {restoring ? <AppText>Checking for unfinished imports…</AppText> : <>
      <AppText accessibilityRole="alert">LifeOS could not read the previous request on this device. Imports are paused to prevent duplicates.</AppText>
      <ActionButton label="Check again" onPress={() => setAttempt(value => value + 1)} />
    </>}
  </View>;

  const canConfirm = !!context && sources.length > 0 && !pending && !busy;
  const review = (() => { try { return context ? importSources().map(source => ({ source, result: reconcileImportSource(source, source.context!) })) : []; }
    catch { return []; } })();

  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page}>
    <StatementPdfWorker ref={pdfWorker} />
    <ActionButton secondary label="Back to Finance" onPress={() => router.canGoBack() ? router.back() : router.replace("/finance")} />
    <AppText accessibilityRole="header" style={styles.title}>Import statement</AppText>
    <AppText style={styles.muted}>CSV, XLSX, and supported selectable-text PDFs are read on this device. Only reviewed transactions are sent to Finance.</AppText>

    {pendingMessage ? <Card><AppText accessibilityRole="alert" style={styles.warning}>{pendingMessage}</AppText>
      <ActionButton secondary disabled={busy} label="Check original request status" onPress={() => void retryPendingStatus()} />
      {pending?.command === "confirm" && frozenConfirm.current ? <ActionButton disabled={busy} label="Retry same confirmation" onPress={() => void onConfirm()} /> : null}
      {pending?.command === "rollback" ? <ActionButton disabled={busy} label="Retry same rollback" onPress={() => void onRollback(pending.batchId)} /> : null}</Card> : null}
    {error ? <Card><AppText accessibilityRole="alert" style={styles.error}>{error}</AppText><ActionButton secondary disabled={busy} label="Dismiss" onPress={() => setError("")} /></Card> : null}
    {busy ? <View style={styles.row}><ActivityIndicator color={colors.accent} /><AppText>{busyLabel}</AppText></View> : null}
    {receipt ? <Card><AppText style={styles.section}>Import result: {receipt.state}</AppText><AppText>Batch {receipt.batch_id}</AppText>
      <AppText>{receipt.created_count ?? 0} created · {receipt.linked_count ?? 0} linked · {receipt.excluded_count ?? 0} excluded</AppText>
      {receipt.void_count !== undefined ? <AppText>{receipt.void_count} created Finance transactions voided by the guarded rollback.</AppText> : null}</Card> : null}

    {!pending ? <Card><AppText style={styles.section}>Local statement files</AppText>
      <AppText style={styles.muted}>Select one statement, or two for an explicitly reviewed internal transfer. Limits: CSV 512 KiB, XLSX 2 MiB, PDF 1 MiB, up to 300 CSV rows / 250 imported movements.</AppText>
      <ActionButton disabled={busy} label={sources.some(source => source.sourceNo === 1) ? "Replace first statement" : "Choose first statement"} onPress={() => void pickSource(1)} />
      <ActionButton secondary disabled={busy || sources.length === 0} label={sources.some(source => source.sourceNo === 2) ? "Replace second statement" : "Add second statement for transfer review"} onPress={() => void pickSource(2)} />
      {sources.map(source => <View key={source.sourceNo} style={styles.sourceHeader}>
        <AppText>Statement {source.sourceNo}: {source.format.toUpperCase()} · {source.fileName}</AppText>
        {source.statement.sheetNames?.length ? <View style={styles.row}><AppText>Worksheet</AppText>{source.statement.sheetNames.map((name, index) =>
          <Choice key={name} label={name} active={source.sheetIndex === index + 1} disabled={busy} onPress={() => void changeSheet(source, index + 1)} />)}</View> : null}
        <ActionButton secondary disabled={busy} label="Remove statement" onPress={() => {
          fileBytes.current.get(source.sourceNo)?.fill(0); fileBytes.current.delete(source.sourceNo);
          setSources(current => current.filter(item => item.sourceNo !== source.sourceNo)); setContext(null);
        }} />
      </View>)}
    </Card> : null}

    {!pending && sources.map(source => <View key={`review-${source.sourceNo}`}>
      <Card><AppText style={styles.section}>Statement {source.sourceNo} mapping and period</AppText>
        <AppText style={styles.muted}>Keep the raw evidence on this device. Choose the account and the complete statement period, including days without transactions.</AppText>
        <AppText>INR account</AppText><View style={styles.row}>{accounts.map(account => <Choice key={account.id} label={account.name} active={source.accountId === account.id}
          disabled={busy || !!pending} onPress={() => changeAccount(source, account.id)} />)}</View>
        {source.statement.mapping ? <AppText>Header row {source.statement.mapping.headerRow + 1}</AppText> : <AppText style={styles.warning}>Choose the transaction header row and map the columns.</AppText>}
        <View style={styles.row}>{source.statement.rows.slice(0, 25).map((cells, index) => <Choice key={`header-${index}`} label={`Row ${index + 1}${source.statement.mapping?.headerRow === index ? " · header" : ""}`}
          active={source.statement.mapping?.headerRow === index} disabled={busy} onPress={() => setHeader(source, index)} />)}</View>
        {MAPPING_FIELDS.map(({ field, label }) => <View key={field} style={styles.mappingRow}><AppText>{label}</AppText><View style={styles.row}>
          <Choice label="Not mapped" active={(source.statement.mapping ?? emptyMapping(0))[field] === null} disabled={busy}
            onPress={() => setMapping(source, field, null)} />
          {(source.statement.rows[source.statement.mapping?.headerRow ?? 0] ?? []).map((header, index) => <Choice key={`${field}-${index}`}
            label={`${index + 1}: ${header || "(blank)"}`} active={(source.statement.mapping ?? emptyMapping(0))[field] === index} disabled={busy}
            onPress={() => setMapping(source, field, index)} />)}
        </View></View>)}
        <AppText>Date convention</AppText><View style={styles.row}><Choice label="Day first" active={source.statement.dateOrder === "day-first"} disabled={busy}
          onPress={() => { const statement = { ...source.statement, dateOrder: "day-first" as const }; updateStatement(source, statement); }} />
          <Choice label="Month first" active={source.statement.dateOrder === "month-first"} disabled={busy}
            onPress={() => { const statement = { ...source.statement, dateOrder: "month-first" as const }; updateStatement(source, statement); }} />
          <Choice label="ISO / Excel dates" active={source.statement.dateOrder === null} disabled={busy}
            onPress={() => { const statement = { ...source.statement, dateOrder: null }; updateStatement(source, statement); }} /></View>
        <AppText>Decimal separator</AppText><View style={styles.row}><Choice label="Automatic when unambiguous" active={source.statement.decimalOrder === null} disabled={busy}
          onPress={() => { const statement = { ...source.statement, decimalOrder: null }; updateStatement(source, statement); }} />
          <Choice label="Dot · 1,234.56" active={source.statement.decimalOrder === "dot"} disabled={busy}
            onPress={() => { const statement = { ...source.statement, decimalOrder: "dot" as const }; updateStatement(source, statement); }} />
          <Choice label="Comma · 1.234,56" active={source.statement.decimalOrder === "comma"} disabled={busy}
            onPress={() => { const statement = { ...source.statement, decimalOrder: "comma" as const }; updateStatement(source, statement); }} /></View>
        <View style={styles.row}><TextInput accessibilityLabel={`Statement ${source.sourceNo} start date`} placeholder="Start YYYY-MM-DD" placeholderTextColor={colors.secondaryText}
          value={source.start} onChangeText={start => setSource(source.sourceNo, { start, periodInferred: false }, true)} style={[styles.input, styles.short]} />
          <TextInput accessibilityLabel={`Statement ${source.sourceNo} exclusive end date`} placeholder="End exclusive YYYY-MM-DD" placeholderTextColor={colors.secondaryText}
            value={source.endExclusive} onChangeText={endExclusive => setSource(source.sourceNo, { endExclusive, periodInferred: false }, true)} style={[styles.input, styles.short]} /></View>
        {source.periodInferred ? <AppText style={styles.warning}>Period inferred from the first and last transaction dates. Correct it to the full statement coverage before reconciling.</AppText> : null}
        <AppText>Reconciliation</AppText><View style={styles.row}><Choice label="Unverified subset" active={source.mode === "unverified"} disabled={busy}
          onPress={() => setSource(source.sourceNo, { mode: "unverified", acknowledgeUnverified: false }, false)} />
          <Choice label="Verified complete statement" active={source.mode === "verified"} disabled={busy}
            onPress={() => setSource(source.sourceNo, { mode: "verified", acknowledgeUnverified: false }, false)} /></View>
        <View style={styles.row}><TextInput accessibilityLabel="Statement opening balance in rupees" keyboardType="decimal-pad" placeholder="Opening balance ₹ (optional)"
          placeholderTextColor={colors.secondaryText} value={source.openingInput} onChangeText={value => setAnchor(source, "opening", value)} style={[styles.input, styles.short]} />
          <TextInput accessibilityLabel="Statement closing balance in rupees" keyboardType="decimal-pad" placeholder="Closing balance ₹ (optional)"
            placeholderTextColor={colors.secondaryText} value={source.closingInput} onChangeText={value => setAnchor(source, "closing", value)} style={[styles.input, styles.short]} /></View>
        {source.mode === "unverified" ? <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: source.acknowledgeUnverified }}
          onPress={() => setSource(source.sourceNo, { acknowledgeUnverified: !source.acknowledgeUnverified }, false)} style={styles.row}>
          <AppText>{source.acknowledgeUnverified ? "☑" : "☐"} I understand this import is unverified and may omit statement rows.</AppText></Pressable> : null}
        {source.anchorError ? <AppText style={styles.error}>{source.anchorError}</AppText> : null}
      </Card>

      {source.rows.map(row => <Card key={`${source.sourceNo}-${row.rowNo}`}>
        <View style={styles.row}><AppText style={styles.section}>Row {row.rowNo}</AppText><AppText style={styles.muted}>{row.sourceLocator}</AppText></View>
        {row.error ? <AppText style={styles.error}>Needs correction: {row.error}</AppText> : null}
        <TextInput accessibilityLabel={`Row ${row.rowNo} booking date`} placeholder="Booking date YYYY-MM-DD" placeholderTextColor={colors.secondaryText}
          value={row.dateInput} onChangeText={value => correctDate(source, row, value)} style={styles.input} />
        <TextInput accessibilityLabel={`Row ${row.rowNo} description`} placeholder="Statement description (local only)" placeholderTextColor={colors.secondaryText}
          value={row.description} onChangeText={value => {
            let suggestionId: string | null = null; let suggestionName: string | null = null;
            if (row.side === "debit" && classifier) {
              const suggestion = suggestExpenseCategory({ description: value,
                categories: categories.map(category => ({ id: category.id, name: category.name, kind: category.kind, archived: !!category.archived_at })), ...classifier });
              suggestionId = suggestion.categoryId; suggestionName = suggestion.categoryName;
            }
            updateRow(source.sourceNo, row.rowNo, { description: value, categoryId: null, suggestionId, suggestionName,
              decision: "create", transactionId: null, expectedRevision: null, transferPairId: null, distinctAck: false }, true);
          }} style={styles.input} />
        {row.reference ? <AppText style={styles.muted}>Reference (local only): {row.reference}</AppText> : null}
        <View style={styles.row}><Choice label="Debit" active={row.side === "debit"} disabled={busy} onPress={() => updateRow(source.sourceNo, row.rowNo,
          { side: "debit", categoryId: null, decision: "create", transactionId: null, expectedRevision: null, transferPairId: null, distinctAck: false }, true)} />
          <Choice label="Credit" active={row.side === "credit"} disabled={busy} onPress={() => updateRow(source.sourceNo, row.rowNo,
            { side: "credit", categoryId: null, decision: "create", transactionId: null, expectedRevision: null, transferPairId: null, distinctAck: false }, true)} />
          <TextInput accessibilityLabel={`Row ${row.rowNo} corrected INR amount`} keyboardType="decimal-pad" placeholder="Amount ₹" placeholderTextColor={colors.secondaryText}
            value={row.amountInput} onChangeText={value => correctAmount(source, row, value)} style={[styles.input, styles.amount]} /></View>
        <TextInput accessibilityLabel={`Row ${row.rowNo} Finance note`} placeholder="Finance note to save (optional; statement description is not saved)"
          placeholderTextColor={colors.secondaryText} value={row.note} maxLength={500} onChangeText={note => updateRow(source.sourceNo, row.rowNo, { note }, false)} style={styles.input} />
        {row.side === "debit" && row.suggestionId && row.categoryId !== row.suggestionId ? <View style={styles.row}>
          <AppText style={styles.muted}>On-device suggestion: {row.suggestionName}. Confirm or choose a category.</AppText>
          <ActionButton secondary disabled={busy} label={`Accept ${row.suggestionName ?? "suggestion"}`} onPress={() => updateRow(source.sourceNo, row.rowNo, { categoryId: row.suggestionId }, false)} />
        </View> : null}
        {row.side ? <View style={styles.row}>{categories.filter(category => !category.archived_at && category.kind === (row.side === "debit" ? "expense" : "income"))
          .map(category => <Choice key={category.id} label={category.name} active={row.categoryId === category.id} disabled={busy}
            onPress={() => updateRow(source.sourceNo, row.rowNo, { categoryId: category.id }, false)} />)}</View> : null}
        <View style={styles.row}><Choice label="Create new Finance entry" active={row.decision === "create"} disabled={busy || row.decision === "transfer"}
          onPress={() => updateRow(source.sourceNo, row.rowNo, { decision: "create", transactionId: null, expectedRevision: null, transferPairId: null }, true)} />
          {source.mode === "unverified" ? <Choice label="Exclude this row" active={row.decision === "exclude"} disabled={busy}
            onPress={() => updateRow(source.sourceNo, row.rowNo, { decision: "exclude", transactionId: null, expectedRevision: null }, true)} /> : null}
          {row.decision === "transfer" && row.transferPairId ? <Choice label="Unpair transfer" active onPress={() => unpair(row.transferPairId!)} /> : null}</View>
        {context && context.sources.some(item => item.source_no === source.sourceNo) ? <MatchReview context={context.sources.find(item => item.source_no === source.sourceNo)!} row={row} onLink={candidate => updateRow(source.sourceNo, row.rowNo,
          { decision: "link", transactionId: candidate.id, expectedRevision: candidate.revision, categoryId: null, transferPairId: null }, false)} /> : null}
        {(row.decision === "create" || row.decision === "transfer") && (repeatedKeys.has(`${source.sourceNo}:${row.rowNo}`) || context?.sources.find(item => item.source_no === source.sourceNo)?.legs.some(leg => leg.status === "posted"
          && leg.side === row.side && leg.amount_minor === row.amountMinor && Math.abs(Date.parse(`${leg.booked_on}T00:00:00Z`) - Date.parse(`${row.bookingDate}T00:00:00Z`)) <= 86_400_000))
          ? <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: row.distinctAck }} onPress={() => updateRow(source.sourceNo, row.rowNo,
            { distinctAck: !row.distinctAck }, false)}><AppText style={styles.warning}>{row.distinctAck ? "☑" : "☐"} I reviewed this as a distinct payment or transfer movement, not a duplicate.</AppText></Pressable> : null}
      </Card>)}
    </View>)}

    {transferSuggestions.map(candidate => <Card key={`${candidate.debitSource}-${candidate.debitRow}-${candidate.creditSource}-${candidate.creditRow}`}>
      <AppText>Possible internal transfer · ₹{minorInput(candidate.amountMinor)} · same date · accounts differ</AppText>
      <AppText style={styles.muted}>This is only a suggestion. Pairing creates one transfer and updates both account balances without treating it as spending or income.</AppText>
      <ActionButton secondary disabled={busy} label="Review and pair as one transfer" onPress={() => markTransfer(candidate)} />
    </Card>)}

    {sources.length > 0 ? <Card><AppText style={styles.section}>Finance reconciliation</AppText>
      {review.map(({ source, result }) => <View key={source.sourceNo} style={styles.reviewBlock}>
        <AppText>Statement {source.sourceNo} · opening ledger {minorInput(result.ledgerOpening.toString())} · closing ledger {minorInput(result.ledgerClosing.toString())}</AppText>
        <AppText>New delta {minorInput(result.createdDelta.toString())} · projected closing {minorInput(result.projectedClosing.toString())}</AppText>
        <AppText>Statement anchors {result.opening === null ? "opening missing" : `opening ${minorInput(result.opening)}`} · {result.closing === null ? "closing missing" : `closing ${minorInput(result.closing)}`}</AppText>
        <AppText style={result.reconciled ? styles.good : styles.warning}>{result.reconciled ? "Reconciled with current Finance ledger" : "Not reconciled; confirmation is blocked until reviewed"}</AppText>
        {result.missingPostedRows.length ? <AppText style={styles.warning}>{result.missingPostedRows.length} posted Finance entries in this range still need an exact link for verified coverage.</AppText> : null}
      </View>)}
      <ActionButton secondary disabled={busy || !!pending} label={context ? "Refresh balances and duplicate matches" : "Load current balances and duplicate matches"} onPress={() => void refreshReviewContext()} />
      {context?.sources.some(item => item.existing_batch_id) ? <AppText style={styles.error}>One source is already covered by a live import. This import cannot be confirmed.</AppText> : null}
      <AppText style={styles.muted}>Final confirmation sends only selected account IDs, statement range, file digest, integer-paise movements, approved categories/notes and duplicate acknowledgements. Raw files, descriptions, references, and running balances remain local.</AppText>
      <ActionButton disabled={!canConfirm || context?.sources.some(item => item.existing_batch_id)} label={busy ? "Confirming…" : "Confirm reviewed import"} onPress={() => void onConfirm()} />
    </Card> : null}

    <Card><View style={styles.row}><AppText style={styles.section}>Import history</AppText><ActionButton secondary disabled={busy} label="Refresh history" onPress={() => void refreshHistory()} /></View>
      {!history.length ? <AppText style={styles.muted}>No statement import batches yet.</AppText> : history.map(item => <View key={item.batch_id} style={styles.historyItem}>
        <AppText>{item.state} · {new Date(item.committed_at ?? "").toLocaleString()} · {item.created_count} created · {item.linked_count} linked · {item.excluded_count} excluded</AppText>
        {item.sources.map(source => <AppText key={source.source_no} style={styles.muted}>Account {accounts.find(account => account.id === source.account_id)?.name ?? "(archived)"} · {source.format.toUpperCase()} · {source.start} to {source.end_exclusive} · {source.mode}</AppText>)}
        <ActionButton secondary disabled={busy} label="Review batch and rollback eligibility" onPress={() => {
          setSelectedBatch(item.batch_id); setBatchDetail(null); setRollbackReview(null);
          if (owner) void getFinanceImportBatch(owner, item.batch_id).then(setBatchDetail).catch(() => setError("Import detail is unavailable. Refresh history and try again."));
        }} />
        {selectedBatch === item.batch_id && batchDetail ? <View style={styles.reviewBlock}>
          <AppText>Current batch state: {batchDetail.state}. Rollback voids only created rows which remain unchanged and have no dependents. Linked/manual transactions are preserved.</AppText>
          <AppText>{batchDetail.rows.filter(row => row.role === "created").length} created · {batchDetail.rows.filter(row => row.role === "linked").length} linked</AppText>
          {batchDetail.rows.map(row => <AppText key={`${row.source_no}-${row.row_no}`} style={styles.muted}>Source {row.source_no} row {row.row_no}: {row.role}, {row.status}, revision {row.current_revision}</AppText>)}
          {batchDetail.state === "committed" ? rollbackReview === item.batch_id
            ? <View><AppText style={styles.warning}>Confirm guarded rollback for batch {item.batch_id}. Any changed, tagged, archived-account, or dependent created transaction will block the whole rollback.</AppText>
              <ActionButton disabled={busy || !!pending} label="Confirm rollback of this batch" onPress={() => void onRollback(item.batch_id)} /></View>
            : <ActionButton secondary disabled={busy || !!pending} label="Review rollback" onPress={() => setRollbackReview(item.batch_id)} />
            : null}
        </View> : null}
      </View>)}</Card>
  </ScrollView>;

  function setAnchor(source: SourceDraft, which: "opening" | "closing", input: string) {
    let minor: string | null = null; let anchorError = "";
    if (input.trim()) {
      try {
        const value = parseStatementAmount(input, source.statement.decimalOrder, true);
        if (value < -9_223_372_036_854_775_808n || value > 9_223_372_036_854_775_807n) throw new Error("Statement balance exceeds signed bigint range.");
        minor = value.toString();
      } catch (cause) { anchorError = cause instanceof Error ? cause.message : "Enter an exact rupee amount."; }
    }
    setSource(source.sourceNo, which === "opening" ? { openingInput: input, openingMinor: minor, anchorError } : { closingInput: input, closingMinor: minor, anchorError }, false);
  }
}

function MatchReview({ context, row, onLink }: { context: ImportContext["sources"][number]; row: ReviewRow;
  onLink(candidate: { id: string; revision: string }): void }) {
  const legs = context.legs.filter(leg => leg.side === row.side && leg.amount_minor === row.amountMinor
    && Math.abs(Date.parse(`${leg.booked_on}T00:00:00Z`) - Date.parse(`${row.bookingDate}T00:00:00Z`)) <= 86_400_000) ?? [];
  if (!legs.length) return null;
  return <View style={styles.matchList}><AppText style={styles.warning}>Possible matching Finance activity (same amount and within one local day):</AppText>
    {legs.map(leg => <View key={leg.id} style={styles.matchItem}><AppText>{leg.booked_on} · {leg.kind} · {leg.status} · ₹{minorInput(leg.amount_minor)} · rev {leg.revision}</AppText>
      {leg.note ? <AppText style={styles.muted}>Existing Finance note: {leg.note}</AppText> : null}
      {leg.status === "posted" && leg.booked_on === row.bookingDate ? <ActionButton secondary disabled={row.decision === "link"}
        label={row.decision === "link" && row.transactionId === leg.id ? "Linked to this Finance entry" : "Link this exact same-day transaction"}
        onPress={() => onLink({ id: leg.id, revision: leg.revision })} /> : <AppText style={styles.muted}>Void evidence cannot be linked. Correct date drift in the statement or Finance record.</AppText>}
    </View>)}
  </View>;
}

function Choice({ label, active, disabled, onPress }: { label: string; active: boolean; disabled?: boolean; onPress(): void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected: active, disabled: !!disabled }} disabled={disabled} onPress={onPress}
    style={[styles.chip, active && styles.active, disabled && styles.disabled]}><AppText>{label}</AppText></Pressable>;
}

function addDay(value: string): string {
  if (!value) return "";
  const date = new Date(`${value}T00:00:00Z`); date.setUTCDate(date.getUTCDate() + 1);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}
function todayInZone(zone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const fields = Object.fromEntries(parts.map(item => [item.type, item.value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
}
function minorInput(value: string) {
  const negative = value.startsWith("-"); const abs = BigInt(negative ? value.slice(1) : value);
  return `${negative ? "-" : ""}${abs / 100n}.${String(abs % 100n).padStart(2, "0")}`;
}
function hex(bytes: Uint8Array) { return Array.from(bytes, value => value.toString(16).padStart(2, "0")).join(""); }

const styles = StyleSheet.create({
  page: { width: "100%", maxWidth: 980, alignSelf: "center", padding: 20, paddingBottom: 48, gap: 14 },
  title: { fontSize: 28, lineHeight: 36, fontWeight: "700" }, section: { fontSize: 18, fontWeight: "600" }, muted: { color: colors.secondaryText },
  error: { color: colors.error }, warning: { color: colors.warning }, good: { color: colors.success },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 12, borderColor: colors.border, color: colors.text, paddingHorizontal: 12 },
  short: { flex: 1, minWidth: 175 }, amount: { flex: 1, minWidth: 140 },
  row: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 18, backgroundColor: colors.elevated, paddingVertical: 8, paddingHorizontal: 11 },
  active: { borderColor: colors.accent }, disabled: { opacity: 0.55 },
  sourceHeader: { gap: 10, borderTopWidth: 1, borderColor: colors.border, paddingTop: 12 },
  mappingRow: { gap: 6, marginVertical: 4 }, reviewBlock: { gap: 8, borderTopWidth: 1, borderColor: colors.border, paddingTop: 10, marginTop: 8 },
  matchList: { gap: 8, paddingTop: 6 }, matchItem: { gap: 6, borderLeftWidth: 2, borderColor: colors.accent, paddingLeft: 10 },
  historyItem: { gap: 8, borderTopWidth: 1, borderColor: colors.border, paddingVertical: 12 },
});
