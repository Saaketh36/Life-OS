export function isValidTimezone(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 100) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(0);
    return true;
  } catch {
    return false;
  }
}

export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const instant = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(instant.getTime()) && instant.toISOString().slice(0, 10) === value;
}

export function getReportingDate(timezone: string, now = new Date()): string {
  if (!isValidTimezone(timezone) || !Number.isFinite(now.getTime())) {
    throw new Error("Your reporting settings could not be read. Please retry.");
  }
  return reportingDateFormatter(timezone)(now);
}

export function reportingDateFormatter(timezone: string): (date: Date) => string {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
  });
  return date => {
    const parts = formatter.formatToParts(date);
    const get = (name: "year" | "month" | "day") => parts.find(part => part.type === name)?.value ?? "";
    return `${get("year").padStart(4, "0")}-${get("month")}-${get("day")}`;
  };
}

export function getReportingPeriod(timezone: string, now = new Date()): { start: string; end: string } {
  if (!isValidTimezone(timezone) || !Number.isFinite(now.getTime())) {
    throw new Error("Your reporting settings could not be read. Please retry.");
  }
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  if (!Number.isInteger(year) || month < 1 || month > 12) {
    throw new Error("Your reporting settings could not be read. Please retry.");
  }
  const start = `${year}-${String(month).padStart(2, "0")}-01`;
  const next = new Date(Date.UTC(year, month, 1));
  const end = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-01`;
  return { start, end };
}
