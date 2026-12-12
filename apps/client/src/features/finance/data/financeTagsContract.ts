export type FinanceTag = { id: string; name: string; revision: number };
export function parseTags(value: unknown): FinanceTag[] {
  if (!Array.isArray(value)) throw new Error("Tags response is invalid. Retry.");
  return value.map(item => {
    const row = item as FinanceTag;
    const revision = Number(row?.revision);
    if (!row || typeof row.id !== "string" || !row.id || typeof row.name !== "string"
      || !row.name || !Number.isSafeInteger(revision) || revision < 1) throw new Error("Tags response is invalid. Retry.");
    return { id: row.id, name: row.name, revision };
  });
}
export function parseTagLinks(value: unknown): string[] {
  if (!Array.isArray(value) || value.some(item => !item || typeof item.tag_id !== "string")) {
    throw new Error("Transaction tags response is invalid. Retry.");
  }
  return value.map(item => item.tag_id as string);
}
