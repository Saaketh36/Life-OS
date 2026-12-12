type Row = { id: string };
type Page<T extends Row> = { rows: T[]; total: number; page: number; pageSize: number };

/** Reject shortened, changed, or duplicated result pages before using partial totals. */
export async function collectFinancePages<T extends Row>(
  read: (page: number) => Promise<Page<T>>,
  maxRows: number,
  limitMessage: string,
): Promise<T[]> {
  const changedMessage = "Financial records changed while loading. Retry to refresh the full result.";
  const rows: T[] = [];
  const ids = new Set<string>();
  let firstTotal: number | undefined;
  let pageSize: number | undefined;
  for (let page = 0; ; page++) {
    const result = await read(page);
    firstTotal ??= result.total;
    pageSize ??= result.pageSize;
    if (!Number.isSafeInteger(firstTotal) || firstTotal < 0 || !Number.isSafeInteger(pageSize) || pageSize < 1
      || result.total !== firstTotal || result.pageSize !== pageSize || result.page !== page) {
      throw new Error(changedMessage);
    }
    if (firstTotal > maxRows) throw new Error(limitMessage);
    if (result.rows.length !== Math.min(pageSize, firstTotal - rows.length)) throw new Error(changedMessage);
    for (const row of result.rows) {
      if (!row.id || ids.has(row.id)) throw new Error(changedMessage);
      ids.add(row.id);
      rows.push(row);
    }
    if (rows.length === firstTotal) return rows;
  }
}
