import test from "node:test";
import assert from "node:assert/strict";
import {
  autoClockOutIso,
  expectedMinutes,
  formatBalance,
  runningTotals,
  stockholmLocalToIso,
  isoToStockholmInput,
  workedMinutes,
  MAX_SHIFT_MS,
} from "../calc.js";
import { easterSunday, holidayName, holidaysForYear, isRedDay, isWeekend } from "../holidays.js";

const settings = {
  tracking_start_date: "2026-12-27",
  weekday_hours: 8,
  lunch_default_minutes: 45,
};

test("statutory holidays 2026-2027 and eves assumption", () => {
  assert.equal(holidayName("2026-12-25"), "Juldagen");
  assert.equal(holidayName("2026-12-26"), "Annandag jul");
  assert.equal(holidayName("2026-12-24"), null);
  assert.equal(holidayName("2026-12-31"), null);
  assert.equal(holidayName("2027-01-01"), "Nyårsdagen");
  assert.equal(holidayName("2027-01-06"), "Trettondedag jul");
  assert.deepEqual(easterSunday(2027), { month: 3, day: 28 });
  assert.equal(holidayName("2027-03-26"), "Långfredagen");
  assert.equal(holidayName("2027-03-29"), "Annandag påsk");
  assert.equal(holidayName("2027-05-06"), "Kristi himmelsfärdsdag");
  assert.equal(holidayName("2027-06-26"), "Midsommardagen");
  assert.equal(holidayName("2027-06-25"), null);
  assert.equal(holidayName("2027-11-06"), "Alla helgons dag");
  assert.equal(isRedDay("2026-12-27"), true);
  assert.equal(isWeekend("2026-12-27"), true);
  assert.equal(holidaysForYear(2026).size, 13);
});

test("expected hours skip weekends and red days", () => {
  assert.equal(expectedMinutes("2026-12-27", settings), 0);
  assert.equal(expectedMinutes("2026-12-28", settings), 480);
  assert.equal(expectedMinutes("2027-01-01", settings), 0);
  assert.equal(expectedMinutes("2026-12-24", { ...settings, tracking_start_date: "2026-12-01" }), 480);
});

test("worked time deducts lunch and red-day work counts fully", () => {
  const entry = {
    clock_in: "2026-12-28T07:00:00.000Z",
    clock_out: "2026-12-28T16:00:00.000Z",
    lunch_minutes: 45,
    lunch_overridden: true,
  };
  assert.equal(workedMinutes(entry), 8 * 60 + 15);

  const redDay = {
    clock_in: stockholmLocalToIso("2027-01-01", "09:00"),
    clock_out: stockholmLocalToIso("2027-01-01", "12:00"),
    lunch_minutes: 0,
    lunch_overridden: true,
  };
  const totals = runningTotals({
    entriesByDate: { "2027-01-01": redDay },
    settings,
    today: "2027-01-01",
    now: new Date("2027-01-01T12:00:00Z"),
  });
  assert.equal(workedMinutes(redDay), 180);
  assert.equal(expectedMinutes("2027-01-01", settings), 0);
  assert.equal(totals.worked >= 180, true);
});

test("auto clock-out after 12 hours", () => {
  const clockIn = "2026-12-28T06:00:00.000Z";
  const before = new Date(new Date(clockIn).getTime() + MAX_SHIFT_MS - 1000);
  const after = new Date(new Date(clockIn).getTime() + MAX_SHIFT_MS);
  assert.equal(autoClockOutIso(clockIn, before), null);
  assert.equal(autoClockOutIso(clockIn, after), "2026-12-28T18:00:00.000Z");
});

test("Stockholm local conversion roundtrip", () => {
  const iso = stockholmLocalToIso("2026-12-28", "08:15");
  assert.deepEqual(isoToStockholmInput(iso), { date: "2026-12-28", time: "08:15" });
});

test("balance format", () => {
  assert.equal(formatBalance(75), "+1 h 15 min");
  assert.equal(formatBalance(-30), "−30 min");
});
