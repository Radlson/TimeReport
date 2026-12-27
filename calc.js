import { addDays, dayKind, isWeekend, holidayName } from "./holidays.js?v=20261228-1";

export const MAX_SHIFT_MS = 12 * 60 * 60 * 1000;
export const TIMEZONE = "Europe/Stockholm";

export function todayInStockholm(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function formatStockholmTime(iso, withSeconds = false) {
  if (!iso) return "–";
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    second: withSeconds ? "2-digit" : undefined,
    hourCycle: "h23",
  }).format(new Date(iso));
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

export function autoClockOutIso(clockInIso, now = new Date()) {
  if (!clockInIso) return null;
  const start = new Date(clockInIso).getTime();
  if (now.getTime() - start >= MAX_SHIFT_MS) {
    return new Date(start + MAX_SHIFT_MS).toISOString();
  }
  return null;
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
  if (day.clock_in) {
    return [
      {
        clock_in: day.clock_in,
        clock_out: day.clock_out,
        auto_clocked_out: day.auto_clocked_out || false,
        sort_index: 0,
      },
    ];
  }
  return [];
}

export function sortIntervals(intervals) {
  return [...intervals].sort((a, b) => {
    if (a.sort_index !== b.sort_index) return a.sort_index - b.sort_index;
    return new Date(a.clock_in).getTime() - new Date(b.clock_in).getTime();
  });
}

export function openInterval(day, now = new Date()) {
  return sortIntervals(dayIntervals(day)).find((interval) => !interval.clock_out) || null;
}

export function intervalElapsedMs(interval, now = new Date()) {
  if (!interval?.clock_in) return 0;
  const start = new Date(interval.clock_in).getTime();
  const end = interval.clock_out ? new Date(interval.clock_out).getTime() : now.getTime();
  return Math.max(0, end - start);
}

export function grossWorkedMinutes(day, now = new Date()) {
  return Math.round(sortIntervals(dayIntervals(day)).reduce((sum, interval) => sum + intervalElapsedMs(interval, now), 0) / 60000);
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

export function formatMinutes(total) {
  const sign = total < 0 ? "−" : "";
  const abs = Math.abs(Math.round(total));
  const hours = Math.floor(abs / 60);
  const minutes = abs % 60;
  if (hours === 0) return `${sign}${minutes} min`;
  if (minutes === 0) return `${sign}${hours} h`;
  return `${sign}${hours} h ${minutes} min`;
}

export function formatBalance(total) {
  const rounded = Math.round(total);
  if (rounded > 0) return `+${formatMinutes(rounded)}`;
  return formatMinutes(rounded);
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

export function formatIntervalRange(interval) {
  if (!interval?.clock_in) return "–";
  const end = interval.clock_out ? formatStockholmTime(interval.clock_out) : "…";
  return `${formatStockholmTime(interval.clock_in)}–${end}`;
}