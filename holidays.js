/** Swedish public holidays (allmänna helgdagar) per Lag (1989:253).
 * Eves julafton, nyårsafton, midsommarafton and påskafton are days off
 * in this app: expected hours 0, worked time counts as plus.
 */

const HOLIDAY_NAMES = {
  nyarsdagen: "Nyårsdagen",
  trettondag: "Trettondedag jul",
  langfredag: "Långfredagen",
  paskdagen: "Påskdagen",
  annandagPask: "Annandag påsk",
  forstaMaj: "Första maj",
  kristi: "Kristi himmelsfärdsdag",
  pingst: "Pingstdagen",
  nationaldagen: "Nationaldagen",
  midsommar: "Midsommardagen",
  allaHelgon: "Alla helgons dag",
  juldagen: "Juldagen",
  annandagJul: "Annandag jul",
};

function pad(n) {
  return String(n).padStart(2, "0");
}

export function ymd(year, month, day) {
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function parseYmd(dateStr) {
  const [year, month, day] = dateStr.split("-").map(Number);
  return { year, month, day };
}

export function addDays(dateStr, days) {
  const { year, month, day } = parseYmd(dateStr);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  return ymd(utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate());
}

export function weekdayUtc(dateStr) {
  const { year, month, day } = parseYmd(dateStr);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function isWeekend(dateStr) {
  const day = weekdayUtc(dateStr);
  return day === 0 || day === 6;
}

/** Anonymous Gregorian algorithm. Returns { month, day } for Easter Sunday. */
export function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

function saturdayBetween(year, month, startDay, endDay) {
  for (let day = startDay; day <= endDay; day += 1) {
    if (weekdayUtc(ymd(year, month, day)) === 6) return day;
  }
  throw new Error(`No Saturday in ${year}-${month} ${startDay}-${endDay}`);
}

export function holidaysForYear(year) {
  const easter = easterSunday(year);
  const easterDate = ymd(year, easter.month, easter.day);
  const map = new Map();

  const add = (dateStr, name) => {
    map.set(dateStr, name);
  };

  add(ymd(year, 1, 1), HOLIDAY_NAMES.nyarsdagen);
  add(ymd(year, 1, 6), HOLIDAY_NAMES.trettondag);
  add(addDays(easterDate, -2), HOLIDAY_NAMES.langfredag);
  add(easterDate, HOLIDAY_NAMES.paskdagen);
  add(addDays(easterDate, 1), HOLIDAY_NAMES.annandagPask);
  add(ymd(year, 5, 1), HOLIDAY_NAMES.forstaMaj);
  add(addDays(easterDate, 39), HOLIDAY_NAMES.kristi);
  add(addDays(easterDate, 49), HOLIDAY_NAMES.pingst);
  add(ymd(year, 6, 6), HOLIDAY_NAMES.nationaldagen);
  add(ymd(year, 6, saturdayBetween(year, 6, 20, 26)), HOLIDAY_NAMES.midsommar);

  let allSaintsDay = null;
  for (let day = 31; day <= 37; day += 1) {
    const dateStr = day <= 31 ? ymd(year, 10, day) : ymd(year, 11, day - 31);
    if (weekdayUtc(dateStr) === 6) {
      allSaintsDay = dateStr;
      break;
    }
  }
  add(allSaintsDay, HOLIDAY_NAMES.allaHelgon);
  add(ymd(year, 12, 25), HOLIDAY_NAMES.juldagen);
  add(ymd(year, 12, 26), HOLIDAY_NAMES.annandagJul);

  return map;
}

const cache = new Map();

export function holidayName(dateStr) {
  const year = Number(dateStr.slice(0, 4));
  if (!cache.has(year)) cache.set(year, holidaysForYear(year));
  return cache.get(year).get(dateStr) || null;
}

export function eveName(dateStr) {
  const year = Number(dateStr.slice(0, 4));
  const easter = easterSunday(year);
  const easterDate = ymd(year, easter.month, easter.day);
  const midsummer = ymd(year, 6, saturdayBetween(year, 6, 20, 26));
  if (dateStr === ymd(year, 12, 24)) return "Julafton";
  if (dateStr === ymd(year, 12, 31)) return "Nyårsafton";
  if (dateStr === addDays(easterDate, -1)) return "Påskafton";
  if (dateStr === addDays(midsummer, -1)) return "Midsommarafton";
  return null;
}

export function isDayOff(dateStr) {
  return isWeekend(dateStr) || Boolean(holidayName(dateStr)) || Boolean(eveName(dateStr));
}

export function isRedDay(dateStr) {
  return weekdayUtc(dateStr) === 0 || Boolean(holidayName(dateStr));
}

export function dayKind(dateStr) {
  const name = holidayName(dateStr);
  if (name) return { kind: "holiday", label: name };
  const eve = eveName(dateStr);
  if (eve) return { kind: "eve", label: eve };
  if (weekdayUtc(dateStr) === 0) return { kind: "sunday", label: "Söndag" };
  if (weekdayUtc(dateStr) === 6) return { kind: "saturday", label: "Lördag" };
  return { kind: "weekday", label: null };
}
