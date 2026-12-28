import test from "node:test";
import assert from "node:assert/strict";
import {
  autoClockOutDurationMinutes,
  calendarDayMeta,
  dayBalanceMinutes,
  expectedMinutes,
  findOpenRecord,
  formatBalance,
  formatHoursDecimal,
  formatRecordStart,
  formatStockholmTime,
  grossWorkedMinutes,
  isoToStockholmInput,
  stockholmLocalToIso,
  recordGrossMinutes,
  runningTotals,
  workedMinutes,
  MAX_SHIFT_MS,
  parseHoursInput,
} from "../calc.js";
import { easterSunday, eveName, holidayName, holidaysForYear, isDayOff, isRedDay, isWeekend } from "../holidays.js";

const settings = {
  tracking_start_date: "2026-12-27",
  weekday_hours: 8,
  lunch_default_minutes: 45,
};

function day(intervals, lunch = { lunch_minutes: 45, lunch_overridden: true }) {
  return { ...lunch, work_intervals: intervals };
}

test("statutory holidays 2026-2027 and eves as days off", () => {
  assert.equal(holidayName("2026-12-25"), "Juldagen");
  assert.equal(holidayName("2026-12-24"), null);
  assert.equal(eveName("2026-12-24"), "Julafton");
  assert.equal(eveName("2026-12-31"), "Nyårsafton");
  assert.equal(eveName("2027-03-27"), "Påskafton");
  assert.equal(eveName("2027-06-25"), "Midsommarafton");
  assert.equal(isDayOff("2026-12-24"), true);
  assert.equal(isRedDay("2026-12-27"), true);
  assert.equal(holidaysForYear(2026).size, 13);
});

test("expected hours skip weekends, red days and eves", () => {
  assert.equal(expectedMinutes("2026-12-27", settings), 0);
  assert.equal(expectedMinutes("2026-12-28", settings), 480);
  assert.equal(expectedMinutes("2027-01-01", settings), 0);
  assert.equal(expectedMinutes("2026-12-24", { ...settings, tracking_start_date: "2026-12-01" }), 0);
  assert.equal(expectedMinutes("2026-12-31", { ...settings, tracking_start_date: "2026-12-01" }), 0);
});

test("multiple records sum with lunch once per day", () => {
  const multi = day([
    { duration_minutes: 240, sort_index: 0 },
    { duration_minutes: 240, sort_index: 1 },
  ]);
  assert.equal(grossWorkedMinutes(multi), 480);
  assert.equal(workedMinutes(multi), 480 - 45);

  const manual = day([{ duration_minutes: 7.75 * 60, sort_index: 0 }]);
  assert.equal(workedMinutes(manual), 7.75 * 60 - 45);
});

test("open record uses elapsed time capped at 12h", () => {
  const start = "2026-12-28T06:00:00.000Z";
  const row = { started_at: start, duration_minutes: null, sort_index: 0 };
  const before = new Date(new Date(start).getTime() + 2 * 60 * 60 * 1000);
  assert.equal(recordGrossMinutes(row, before), 120);
  const after = new Date(new Date(start).getTime() + MAX_SHIFT_MS);
  assert.equal(autoClockOutDurationMinutes(start, after), 720);
});

test("day balance for calendar coloring", () => {
  const entry = day([{ duration_minutes: 8 * 60, sort_index: 0 }]);
  assert.equal(dayBalanceMinutes("2026-12-28", entry, settings), -45);
  const exact = day([{ duration_minutes: 8 * 60, sort_index: 0 }], { lunch_minutes: 0, lunch_overridden: true });
  assert.equal(dayBalanceMinutes("2026-12-28", exact, settings), 0);
});

test("worked time on red day counts fully as plus", () => {
  const redDay = day([{ duration_minutes: 180, sort_index: 0 }], { lunch_minutes: 0, lunch_overridden: true });
  assert.equal(workedMinutes(redDay), 180);
  assert.equal(expectedMinutes("2027-01-01", settings), 0);
  assert.equal(dayBalanceMinutes("2027-01-01", redDay, settings), 180);
});

test("worked time on an eve counts fully as plus", () => {
  const eve = day([{ duration_minutes: 120, sort_index: 0 }], { lunch_minutes: 0, lunch_overridden: true });
  const eveSettings = { ...settings, tracking_start_date: "2026-12-01" };
  assert.equal(expectedMinutes("2026-12-24", eveSettings), 0);
  assert.equal(dayBalanceMinutes("2026-12-24", eve, eveSettings), 120);
});

test("hours decimal formatting", () => {
  assert.equal(formatHoursDecimal(450), "7.5");
  assert.equal(formatBalance(90), "+1.5 h");
  assert.equal(formatBalance(-30), "−0.5 h");
  assert.equal(parseHoursInput("7.5"), 450);
  assert.equal(parseHoursInput("7.1"), 426);
  assert.equal(parseHoursInput("7.33"), 440);
  assert.equal(formatHoursDecimal(426), "7.1");
  assert.equal(formatHoursDecimal(440), "7.33");
});

test("open record can live on a previous day", () => {
  const found = findOpenRecord([
    { work_date: "2026-12-27", work_intervals: [{ started_at: "2026-12-27T20:00:00.000Z", duration_minutes: 120 }] },
    { work_date: "2026-12-28", work_intervals: [{ started_at: "2026-12-28T07:00:00.000Z", duration_minutes: null }] },
  ]);
  assert.equal(found.entry.work_date, "2026-12-28");
});

test("start clock time is shown separately from decimal hours", () => {
  const iso = stockholmLocalToIso("2026-12-28", "08:15");
  assert.equal(formatStockholmTime(iso), "08:15");
  assert.equal(formatRecordStart({ started_at: iso }), "08:15");
  assert.equal(formatRecordStart({ started_at: null, duration_minutes: 450 }), "–");
  assert.deepEqual(isoToStockholmInput(iso), { date: "2026-12-28", time: "08:15" });
});

test("calendar shows expected hours or daily balance", () => {
  const empty = calendarDayMeta("2026-12-28", null, settings, "2026-12-28");
  assert.deepEqual(empty, { mode: "expected", minutes: 480 });

  const logged = calendarDayMeta(
    "2026-12-28",
    day([{ duration_minutes: 8 * 60, sort_index: 0 }], { lunch_minutes: 0, lunch_overridden: true }),
    settings,
    "2026-12-28",
  );
  assert.deepEqual(logged, { mode: "balance", minutes: 0 });
});