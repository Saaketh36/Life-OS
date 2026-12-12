import { isCalendarDate, isValidTimezone } from "./reportingPeriod.ts";

const DAY_MS = 86_400_000;

/** Finds the first instant of a calendar day, including midnight DST transitions. */
export function localDateBoundary(date: string, timezone: string): string {
  if (!isCalendarDate(date) || !isValidTimezone(timezone)) {
    throw new Error("Enter a valid report date and timezone.");
  }
  const target = Date.parse(`${date}T00:00:00Z`);
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
  const localClock = (instant: number) => {
    const parts = formatter.formatToParts(new Date(instant));
    const get = (kind: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === kind)?.value ?? "";
    return Date.parse(`${get("year").padStart(4, "0")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:${get("second")}Z`);
  };

  // Test offsets on both sides so a repeated midnight chooses its first occurrence.
  const probes = [target - DAY_MS, target, target + DAY_MS];
  const matches = probes.map(instant => target - (localClock(instant) - instant))
    .filter(instant => localClock(instant) === target);
  if (matches.length) return new Date(Math.min(...matches)).toISOString();

  // For a skipped midnight, take the transition into the first available day.
  let left = Math.floor((target - 2 * DAY_MS) / 1000);
  let right = Math.floor((target + 2 * DAY_MS) / 1000);
  while (right - left > 1) {
    const middle = Math.floor((left + right) / 2);
    if (localClock(middle * 1000) < target) left = middle;
    else right = middle;
  }
  return new Date(right * 1000).toISOString();
}
