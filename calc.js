import { addDays, dayKind, isWeekend, holidayName } from "./holidays.js?v=20261228-10";

export const MAX_SHIFT_MS = 12 * 60 * 60 * 1000;
export const MAX_SHIFT_MINUTES = MAX_SHIFT_MS / 60000;
export const TIMEZONE = "Europe/Stockholm";

export function todayInStockholm(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function formatStockholmTime(iso) {
  if (!iso) return "–";
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

function partsInStockholm(ms) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms));
  return Object.fromEntries(parts.filter((p) => p.type !== "literal").map((p) => [p.type, p.value]));
}

export function stockholmLocalToIso(dateStr, timeStr) {
  const [hour, minute] = timeStr.split(":").map(Number);
  const wanted = Date.parse(`${dateStr}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00Z`);
  let instant = wanted;
  for (let i = 0; i < 4; i += 1) {
    const parts = partsInStockholm(instant);
    const asUtc = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`);
    instant += wanted - asUtc;
  }
  return new Date(instant).toISOString();
}

export function isoToStockholmInput(iso) {
  if (!iso) return { date: "", time: "" };
  const parts = partsInStockholm(new Date(iso).getTime());
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
}

export function formatStockholmDate(dateStr, options = {}) {
  const { year, month, day } = {
    year: Number(dateStr.slice(0, 4)),
    month: Number(dateStr.slice(5, 7)),
    day: Number(dateStr.slice(8, 10)),
  };
  const utc = new Date(Date.UTC(year, month - 1, day, 12));
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "UTC",
    weekday: options.weekday,
    day: "numeric",
    month: options.month || "long",
    year: options.year,
  }).format(utc);
}

export function autoClockOutDurationMinutes(startedAtIso, now = new Date()) {
  if (!startedAtIso) return null;
  const start = new Date(startedAtIso).getTime();
  if (now.getTime() - start >= MAX_SHIFT_MS) {
    return MAX_SHIFT_MINUTES;
  }
  return null;
}

/** @deprecated tests only — use autoClockOutDurationMinutes */
export function autoClockOutIso(clockInIso, now = new Date()) {
  const mins = autoClockOutDurationMinutes(clockInIso, now);
  if (mins == null) return null;
  return new Date(new Date(clockInIso).getTime() + MAX_SHIFT_MS).toISOString();
}

export function lunchForEntry(entry, defaultLunch) {
  if (!entry) return defaultLunch;
  if (entry.lunch_overridden) return entry.lunch_minutes;
  return entry.lunch_minutes ?? defaultLunch;
}

export function dayIntervals(day) {
  if (!day) return [];
  if (Array.isArray(day.work_intervals)) return day.work_intervals;
  if (Array.isArray(day.intervals)) return day.intervals;
  return [];
}

export function sortIntervals(intervals) {
  return [...intervals].sort((a, b) => {
    if (a.sort_index !== b.sort_index) return a.sort_index - b.sort_index;
    const aStart = a.started_at ? new Date(a.started_at).getTime() : 0;
    const bStart = b.started_at ? new Date(b.started_at).getTime() : 0;
    return aStart - bStart;
  });
}

export function openInterval(day) {
  return sortIntervals(dayIntervals(day)).find((row) => row.started_at && row.duration_minutes == null) || null;
}

export function findOpenRecord(entries) {
  for (const entry of entries || []) {
    const interval = openInterval(entry);
    if (interval) return { entry, interval };
  }
  return null;
}

export function calendarDayMeta(dateStr, day, settings, today, now = new Date()) {
  const records = dayIntervals(day);
  if (!records.length) {
    return {
      mode: "expected",
      minutes: expectedMinutes(dateStr, settings),
    };
  }
  if (dateStr <= today) {
    return {
      mode: "balance",
      minutes: dayBalanceMinutes(dateStr, day, settings, now),
    };
  }
  return {
    mode: "worked",
    minutes: workedMinutes(day, now, settings.lunch_default_minutes),
  };
}

export function recordGrossMinutes(interval, now = new Date()) {
  if (!interval) return 0;
  if (interval.duration_minutes != null) return interval.duration_minutes;
  if (!interval.started_at) return 0;
  const start = new Date(interval.started_at).getTime();
  const elapsed = Math.max(0, now.getTime() - start);
  return Math.round(Math.min(elapsed, MAX_SHIFT_MS) / 60000);
}

export function grossWorkedMinutes(day, now = new Date()) {
  return sortIntervals(dayIntervals(day)).reduce((sum, interval) => sum + recordGrossMinutes(interval, now), 0);
}

export function workedMinutes(day, now = new Date(), defaultLunch = 45) {
  const gross = grossWorkedMinutes(day, now);
  if (!gross && !dayIntervals(day).length) return 0;
  const lunch = lunchForEntry(day, defaultLunch);
  return Math.max(0, gross - lunch);
}

export function expectedMinutes(dateStr, settings) {
  if (dateStr < settings.tracking_start_date) return 0;
  if (isWeekend(dateStr) || holidayName(dateStr)) return 0;
  return Math.round(Number(settings.weekday_hours) * 60);
}

export function dayBalanceMinutes(dateStr, day, settings, now = new Date()) {
  return workedMinutes(day, now, settings.lunch_default_minutes) - expectedMinutes(dateStr, settings);
}

export function minutesToDecimalHours(minutes) {
  return minutes / 60;
}

export function formatHoursDecimal(totalMinutes, { signed = false } = {}) {
  const rounded = Math.round(totalMinutes);
  const sign = signed ? (rounded > 0 ? "+" : rounded < 0 ? "−" : "") : rounded < 0 ? "−" : "";
  const absMinutes = Math.abs(rounded);
  const hours = absMinutes / 60;
  const text =
    Math.abs(hours - Math.round(hours)) < 0.01
      ? String(Math.round(hours))
      : hours.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
  return `${sign}${text}`;
}

export function formatBalance(totalMinutes) {
  return `${formatHoursDecimal(totalMinutes, { signed: true })} h`;
}

export function parseHoursInput(value) {
  if (value === "" || value == null) return null;
  const hours = Number(value);
  if (!Number.isFinite(hours) || hours < 0) return null;
  return Math.round(hours * 60);
}

export function eachDate(start, end) {
  const dates = [];
  for (let cursor = start; cursor <= end; cursor = addDays(cursor, 1)) {
    dates.push(cursor);
  }
  return dates;
}

export function runningTotals({ entriesByDate, settings, today, now = new Date() }) {
  const start = settings.tracking_start_date;
  let worked = 0;
  let expected = 0;
  if (today < start) {
    return { worked, expected, balance: 0 };
  }
  for (const dateStr of eachDate(start, today)) {
    expected += expectedMinutes(dateStr, settings);
    worked += workedMinutes(entriesByDate[dateStr], now, settings.lunch_default_minutes);
  }
  return { worked, expected, balance: worked - expected };
}

export function weekBounds(dateStr) {
  const day = new Date(`${dateStr}T12:00:00Z`).getUTCDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  const monday = addDays(dateStr, mondayOffset);
  return { monday, sunday: addDays(monday, 6) };
}

export function describeDay(dateStr) {
  return dayKind(dateStr);
}

export function formatRecordHours(interval, now = new Date()) {
  const minutes = recordGrossMinutes(interval, now);
  if (!minutes && interval?.started_at && interval.duration_minutes == null) {
    return "pågår";
  }
  return `${formatHoursDecimal(minutes)} h`;
}

export function formatRecordStart(interval) {
  return interval?.started_at ? formatStockholmTime(interval.started_at) : "–";
}

export function canManualClockOut(interval, now = new Date()) {
  if (!interval?.started_at || interval.duration_minutes != null) return false;
  return now.getTime() - new Date(interval.started_at).getTime() < MAX_SHIFT_MS;
}