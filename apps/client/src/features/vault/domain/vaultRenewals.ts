import { isCalendarDate } from "../../../shared/utils/reportingPeriod.ts";

export function deviceCalendarDate(now = new Date()): string {
  return [String(now.getFullYear()).padStart(4, "0"), String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0")].join("-");
}

// Use UTC only to count calendar days. The reference date is local to the device.
// Keep the returned items inside the unlocked view, never in reminder history.
export function vaultRenewals<T extends { metadata: { expiryDate: string | null } }>(
  items: readonly T[], today: string,
) {
  if (!isCalendarDate(today)) return [];
  const start = Date.parse(today);
  const reminders: Array<{ item: T; date: string; days: number }> = [];
  for (const item of items) {
    const date = item.metadata.expiryDate;
    if (!isCalendarDate(date)) continue;
    const days = (Date.parse(date) - start) / 86_400_000;
    if (days <= 30) reminders.push({ item, days, date });
  }
  // Show upcoming deadlines first so an old expired document cannot hide today's renewal.
  return reminders.sort((a, b) => {
    if (a.days < 0 && b.days < 0) return b.days - a.days;
    if (a.days < 0) return 1;
    if (b.days < 0) return -1;
    return a.days - b.days;
  });
}

export function expiryLabel(days: number) {
  if (days === 0) return "Expires today";
  if (days === 1) return "Expires tomorrow";
  if (days === -1) return "Expired yesterday";
  return days < 0 ? "Expired " + -days + " days ago" : "Expires in " + days + " days";
}
