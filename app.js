import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/+esm";
import { OWNER_EMAIL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./config.js";
import { addDays, weekdayUtc, ymd } from "./holidays.js";
import {
  autoClockOutIso,
  describeDay,
  eachDate,
  expectedMinutes,
  formatBalance,
  formatMinutes,
  formatStockholmDate,
  formatStockholmTime,
  isoToStockholmInput,
  lunchForEntry,
  runningTotals,
  stockholmLocalToIso,
  todayInStockholm,
  weekBounds,
  workedMinutes,
} from "./calc.js";

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

const state = {
  session: null,
  settings: null,
  entries: [],
  monthCursor: todayInStockholm().slice(0, 7),
  editingDate: null,
  setupNeeded: false,
};

const els = {
  gate: document.getElementById("gate"),
  gateForm: document.getElementById("gate-form"),
  gateLead: document.getElementById("gate-lead"),
  gateError: document.getElementById("gate-error"),
  gateSubmit: document.getElementById("gate-submit"),
  password: document.getElementById("password"),
  confirmWrap: document.getElementById("confirm-wrap"),
  confirm: document.getElementById("password-confirm"),
  app: document.getElementById("app"),
  logout: document.getElementById("logout"),
  balanceValue: document.getElementById("balance-value"),
  todayKicker: document.getElementById("today-kicker"),
  todayTitle: document.getElementById("today-title"),
  dayBadge: document.getElementById("day-badge"),
  liveStatus: document.getElementById("live-status"),
  liveWorked: document.getElementById("live-worked"),
  clockBtn: document.getElementById("clock-btn"),
  clockInLabel: document.getElementById("clock-in-label"),
  clockOutLabel: document.getElementById("clock-out-label"),
  lunchSource: document.getElementById("lunch-source"),
  lunchToday: document.getElementById("lunch-today"),
  lunchChips: document.getElementById("lunch-chips"),
  todayNotes: document.getElementById("today-notes"),
  saveToday: document.getElementById("save-today"),
  statWorked: document.getElementById("stat-worked"),
  statExpected: document.getElementById("stat-expected"),
  statWeek: document.getElementById("stat-week"),
  weekList: document.getElementById("week-list"),
  monthLabel: document.getElementById("month-label"),
  calendarGrid: document.getElementById("calendar-grid"),
  prevMonth: document.getElementById("prev-month"),
  nextMonth: document.getElementById("next-month"),
  settingsForm: document.getElementById("settings-form"),
  weeklyHours: document.getElementById("weekly-hours"),
  weekdayHours: document.getElementById("weekday-hours"),
  lunchDefault: document.getElementById("lunch-default"),
  trackingStart: document.getElementById("tracking-start"),
  editDialog: document.getElementById("edit-dialog"),
  editForm: document.getElementById("edit-form"),
  editTitle: document.getElementById("edit-title"),
  editKind: document.getElementById("edit-kind"),
  editIn: document.getElementById("edit-in"),
  editOut: document.getElementById("edit-out"),
  editLunch: document.getElementById("edit-lunch"),
  editNotes: document.getElementById("edit-notes"),
  editError: document.getElementById("edit-error"),
  editCancel: document.getElementById("edit-cancel"),
  editDelete: document.getElementById("edit-delete"),
};

function showError(node, message) {
  node.hidden = !message;
  node.textContent = message || "";
}

function entriesByDate() {
  return Object.fromEntries(state.entries.map((entry) => [entry.work_date, entry]));
}

function todayEntry() {
  return entriesByDate()[todayInStockholm()] || null;
}

async function loadSetupFlag() {
  const { data, error } = await supabase.from("setup_state").select("owner_claimed").eq("singleton", true).maybeSingle();
  if (error) throw error;
  state.setupNeeded = !data?.owner_claimed;
}

function renderGate() {
  els.gate.hidden = false;
  els.app.hidden = true;
  if (state.setupNeeded) {
    els.gateLead.textContent = "Första starten: välj ett lösenord. Det sparas i Supabase, inte i den här sajten.";
    els.gateSubmit.textContent = "Spara lösenord";
    els.password.autocomplete = "new-password";
    els.confirmWrap.hidden = false;
    els.confirm.required = true;
  } else {
    els.gateLead.textContent = "Logga in med ditt lösenord.";
    els.gateSubmit.textContent = "Logga in";
    els.password.autocomplete = "current-password";
    els.confirmWrap.hidden = true;
    els.confirm.required = false;
  }
}

async function signIn(password) {
  const { error } = await supabase.auth.signInWithPassword({
    email: OWNER_EMAIL,
    password,
  });
  if (error) throw error;
}

async function setupPassword(password) {
  const { data, error } = await supabase.auth.signUp({
    email: OWNER_EMAIL,
    password,
  });
  if (error) throw error;
  if (!data.session) {
    await signIn(password);
  }
}

async function fetchAll() {
  const [{ data: settings, error: settingsError }, { data: entries, error: entriesError }] = await Promise.all([
    supabase.from("settings").select("*").maybeSingle(),
    supabase.from("time_entries").select("*").order("work_date", { ascending: true }),
  ]);
  if (settingsError) throw settingsError;
  if (entriesError) throw entriesError;
  if (!settings) throw new Error("Kunde inte läsa inställningar.");
  state.settings = settings;
  state.entries = entries || [];
  await applyAutoClockOuts();
}

async function applyAutoClockOuts() {
  const now = new Date();
  const open = state.entries.filter((entry) => entry.clock_in && !entry.clock_out);
  for (const entry of open) {
    const clockOut = autoClockOutIso(entry.clock_in, now);
    if (!clockOut) continue;
    const { data, error } = await supabase
      .from("time_entries")
      .update({ clock_out: clockOut, auto_clocked_out: true })
      .eq("id", entry.id)
      .select("*")
      .maybeSingle();
    if (error) throw error;
    if (data) {
      state.entries = state.entries.map((row) => (row.id === data.id ? data : row));
    }
  }
}

async function upsertEntry(patch) {
  const userId = state.session.user.id;
  const existing = entriesByDate()[patch.work_date];
  if (existing) {
    const { data, error } = await supabase
      .from("time_entries")
      .update(patch)
      .eq("id", existing.id)
      .select("*")
      .maybeSingle();
    if (error) throw error;
    state.entries = state.entries.map((row) => (row.id === data.id ? data : row));
    return data;
  }
  const { data, error } = await supabase
    .from("time_entries")
    .insert({
      user_id: userId,
      lunch_minutes: state.settings.lunch_default_minutes,
      lunch_overridden: false,
      ...patch,
    })
    .select("*")
    .maybeSingle();
  if (error) throw error;
  state.entries = [...state.entries, data].sort((a, b) => a.work_date.localeCompare(b.work_date));
  return data;
}

function renderApp() {
  els.gate.hidden = true;
  els.app.hidden = false;
  const today = todayInStockholm();
  const now = new Date();
  const entry = todayEntry();
  const kind = describeDay(today);
  const totals = runningTotals({
    entriesByDate: entriesByDate(),
    settings: state.settings,
    today,
    now,
  });
  const lunch = entry ? lunchForEntry(entry, state.settings.lunch_default_minutes) : state.settings.lunch_default_minutes;
  const worked = workedMinutes(entry, now, state.settings.lunch_default_minutes);

  els.todayKicker.textContent = formatStockholmDate(today, { weekday: "long", month: "long" });
  els.todayTitle.textContent = "Idag";
  els.dayBadge.textContent = kind.label || (expectedMinutes(today, state.settings) ? `Vardag · ${state.settings.weekday_hours} h` : "Ingen förväntad tid");
  els.dayBadge.className = `badge${kind.kind === "holiday" || kind.kind === "sunday" ? " holiday" : ""}`;

  if (!entry?.clock_in) {
    els.liveStatus.textContent = "Inte instämplad";
    els.clockBtn.textContent = "Stämpla in";
    els.clockBtn.classList.remove("out");
    els.clockBtn.disabled = false;
  } else if (!entry.clock_out) {
    els.liveStatus.textContent = `Instämplad ${formatStockholmTime(entry.clock_in)}`;
    els.clockBtn.textContent = "Stämpla ut";
    els.clockBtn.classList.add("out");
    els.clockBtn.disabled = false;
  } else {
    els.liveStatus.textContent = entry.auto_clocked_out
      ? "Utstämplad automatiskt efter 12 timmar"
      : `Utstämplad ${formatStockholmTime(entry.clock_out)}`;
    els.clockBtn.textContent = "Dagen är klar";
    els.clockBtn.classList.remove("out");
    els.clockBtn.disabled = true;
  }

  els.liveWorked.textContent = formatMinutes(worked);
  els.clockInLabel.textContent = formatStockholmTime(entry?.clock_in);
  els.clockOutLabel.textContent = formatStockholmTime(entry?.clock_out);
  els.lunchToday.value = String(lunch);
  els.lunchSource.textContent = entry?.lunch_overridden ? "Manuellt ändrad" : `Standard ${state.settings.lunch_default_minutes} min`;
  els.todayNotes.value = entry?.notes || "";
  [...els.lunchChips.querySelectorAll("button")].forEach((button) => {
    button.classList.toggle("active", Number(button.dataset.lunch) === Number(lunch));
  });

  els.balanceValue.textContent = formatBalance(totals.balance);
  els.statWorked.textContent = formatMinutes(totals.worked);
  els.statExpected.textContent = formatMinutes(totals.expected);

  const { monday, sunday } = weekBounds(today);
  let weekWorked = 0;
  els.weekList.innerHTML = "";
  for (const dateStr of eachDate(monday, sunday)) {
    const dayEntry = entriesByDate()[dateStr];
    const minutes = workedMinutes(dayEntry, now, state.settings.lunch_default_minutes);
    weekWorked += minutes;
    const item = document.createElement("li");
    const info = describeDay(dateStr);
    if (info.kind === "holiday" || info.kind === "sunday") item.classList.add("holiday");
    item.innerHTML = `<span>${formatStockholmDate(dateStr, { weekday: "short", month: "short" })}</span><span>${info.label || ""}</span><strong>${formatMinutes(minutes)}</strong>`;
    els.weekList.appendChild(item);
  }
  els.statWeek.textContent = formatMinutes(weekWorked);

  els.weeklyHours.value = state.settings.weekly_hours;
  els.weekdayHours.value = state.settings.weekday_hours;
  els.lunchDefault.value = state.settings.lunch_default_minutes;
  els.trackingStart.value = state.settings.tracking_start_date;

  renderCalendar(now);
}

function renderCalendar(now) {
  const [year, month] = state.monthCursor.split("-").map(Number);
  els.monthLabel.textContent = new Intl.DateTimeFormat("sv-SE", { month: "long", year: "numeric" }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  );
  const first = ymd(year, month, 1);
  const startPad = (weekdayUtc(first) + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const today = todayInStockholm();
  els.calendarGrid.innerHTML = "";

  for (let i = 0; i < startPad; i += 1) {
    const empty = document.createElement("div");
    empty.className = "calendar-day empty";
    els.calendarGrid.appendChild(empty);
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    const dateStr = ymd(year, month, day);
    const button = document.createElement("button");
    button.type = "button";
    const info = describeDay(dateStr);
    button.className = "calendar-day";
    if (dateStr === today) button.classList.add("today");
    if (info.kind === "saturday" || info.kind === "sunday") button.classList.add("weekend");
    if (info.kind === "holiday" || info.kind === "sunday") button.classList.add("holiday");
    const entry = entriesByDate()[dateStr];
    const minutes = workedMinutes(entry, now, state.settings.lunch_default_minutes);
    const expected = expectedMinutes(dateStr, state.settings);
    button.innerHTML = `<span class="day-num">${day}</span><span class="day-meta">${info.label || (minutes ? formatMinutes(minutes) : expected ? `${state.settings.weekday_hours} h` : "")}</span>`;
    if (minutes && info.label) {
      button.querySelector(".day-meta").textContent = `${info.label} · ${formatMinutes(minutes)}`;
    } else if (minutes) {
      button.querySelector(".day-meta").textContent = formatMinutes(minutes);
    }
    button.addEventListener("click", () => openEditor(dateStr));
    els.calendarGrid.appendChild(button);
  }
}

function openEditor(dateStr) {
  state.editingDate = dateStr;
  const entry = entriesByDate()[dateStr];
  const info = describeDay(dateStr);
  els.editTitle.textContent = formatStockholmDate(dateStr, { weekday: "long", day: "numeric", month: "long" });
  els.editKind.textContent = info.label || "Vardag";
  els.editIn.value = isoToStockholmInput(entry?.clock_in).time;
  els.editOut.value = isoToStockholmInput(entry?.clock_out).time;
  els.editLunch.value = String(entry ? lunchForEntry(entry, state.settings.lunch_default_minutes) : state.settings.lunch_default_minutes);
  els.editNotes.value = entry?.notes || "";
  showError(els.editError, "");
  els.editDialog.showModal();
}

async function saveLunch(minutes, overridden = true) {
  const today = todayInStockholm();
  await upsertEntry({
    work_date: today,
    lunch_minutes: minutes,
    lunch_overridden: overridden,
    notes: els.todayNotes.value || null,
    clock_in: todayEntry()?.clock_in || null,
    clock_out: todayEntry()?.clock_out || null,
  });
  renderApp();
}

async function bootApp() {
  await fetchAll();
  renderApp();
}

els.gateForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  showError(els.gateError, "");
  const password = els.password.value;
  try {
    if (state.setupNeeded) {
      if (password.length < 8) throw new Error("Lösenordet behöver minst 8 tecken.");
      if (password !== els.confirm.value) throw new Error("Lösenorden matchar inte.");
      await setupPassword(password);
    } else {
      await signIn(password);
    }
    const { data } = await supabase.auth.getSession();
    state.session = data.session;
    els.password.value = "";
    els.confirm.value = "";
    await bootApp();
  } catch (error) {
    showError(els.gateError, error.message === "Invalid login credentials" ? "Fel lösenord." : error.message);
  }
});

els.logout.addEventListener("click", async () => {
  await supabase.auth.signOut();
  state.session = null;
  state.settings = null;
  state.entries = [];
  els.password.value = "";
  els.confirm.value = "";
  await loadSetupFlag();
  renderGate();
});

els.clockBtn.addEventListener("click", async () => {
  const today = todayInStockholm();
  const entry = todayEntry();
  try {
    if (!entry?.clock_in) {
      await upsertEntry({
        work_date: today,
        clock_in: new Date().toISOString(),
        clock_out: null,
        lunch_minutes: Number(els.lunchToday.value || state.settings.lunch_default_minutes),
        lunch_overridden: Number(els.lunchToday.value) !== state.settings.lunch_default_minutes,
        notes: els.todayNotes.value || null,
      });
    } else if (!entry.clock_out) {
      await upsertEntry({
        work_date: today,
        clock_out: new Date().toISOString(),
        auto_clocked_out: false,
      });
    }
    renderApp();
  } catch (error) {
    alert(error.message);
  }
});

els.lunchChips.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-lunch]");
  if (!button) return;
  try {
    await saveLunch(Number(button.dataset.lunch), true);
  } catch (error) {
    alert(error.message);
  }
});

els.lunchToday.addEventListener("change", async () => {
  try {
    await saveLunch(Number(els.lunchToday.value || 0), true);
  } catch (error) {
    alert(error.message);
  }
});

els.saveToday.addEventListener("click", async () => {
  try {
    await upsertEntry({
      work_date: todayInStockholm(),
      notes: els.todayNotes.value || null,
      lunch_minutes: Number(els.lunchToday.value || state.settings.lunch_default_minutes),
      lunch_overridden: true,
      clock_in: todayEntry()?.clock_in || null,
      clock_out: todayEntry()?.clock_out || null,
    });
    renderApp();
  } catch (error) {
    alert(error.message);
  }
});

els.prevMonth.addEventListener("click", () => {
  const [year, month] = state.monthCursor.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 2, 1));
  state.monthCursor = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
  renderCalendar(new Date());
});

els.nextMonth.addEventListener("click", () => {
  const [year, month] = state.monthCursor.split("-").map(Number);
  const date = new Date(Date.UTC(year, month, 1));
  state.monthCursor = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
  renderCalendar(new Date());
});

els.settingsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const nextDefault = Number(els.lunchDefault.value);
  const { data, error } = await supabase
    .from("settings")
    .update({
      weekly_hours: Number(els.weeklyHours.value),
      weekday_hours: Number(els.weekdayHours.value),
      lunch_default_minutes: nextDefault,
      tracking_start_date: els.trackingStart.value,
    })
    .eq("user_id", state.session.user.id)
    .select("*")
    .maybeSingle();
  if (error) {
    alert(error.message);
    return;
  }
  state.settings = data;
  const today = todayEntry();
  if (today && !today.lunch_overridden) {
    await upsertEntry({ work_date: today.work_date, lunch_minutes: nextDefault });
  }
  renderApp();
});

els.editCancel.addEventListener("click", () => els.editDialog.close());

els.editDelete.addEventListener("click", async () => {
  const entry = entriesByDate()[state.editingDate];
  if (!entry) {
    els.editDialog.close();
    return;
  }
  const { error } = await supabase.from("time_entries").delete().eq("id", entry.id);
  if (error) {
    showError(els.editError, error.message);
    return;
  }
  state.entries = state.entries.filter((row) => row.id !== entry.id);
  els.editDialog.close();
  renderApp();
});

els.editForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const dateStr = state.editingDate;
  const inTime = els.editIn.value;
  const outTime = els.editOut.value;
  try {
    if (!inTime && outTime) throw new Error("Ange instämpling innan utstämpling.");
    const clockIn = inTime ? stockholmLocalToIso(dateStr, inTime) : null;
    let clockOut = outTime ? stockholmLocalToIso(dateStr, outTime) : null;
    if (clockIn && clockOut && clockOut < clockIn) {
      clockOut = stockholmLocalToIso(addDays(dateStr, 1), outTime);
    }
    if (!clockIn && !outTime && !els.editNotes.value) {
      const existing = entriesByDate()[dateStr];
      if (existing) {
        await supabase.from("time_entries").delete().eq("id", existing.id);
        state.entries = state.entries.filter((row) => row.id !== existing.id);
      }
    } else {
      await upsertEntry({
        work_date: dateStr,
        clock_in: clockIn,
        clock_out: clockOut,
        lunch_minutes: Number(els.editLunch.value || 0),
        lunch_overridden: true,
        notes: els.editNotes.value || null,
        auto_clocked_out: false,
      });
    }
    els.editDialog.close();
    renderApp();
  } catch (error) {
    showError(els.editError, error.message);
  }
});

async function init() {
  try {
    await loadSetupFlag();
    const { data } = await supabase.auth.getSession();
    if (data.session) {
      state.session = data.session;
      await bootApp();
    } else {
      renderGate();
    }
  } catch (error) {
    renderGate();
    showError(els.gateError, error.message);
  }
}

setInterval(async () => {
  if (!state.session || !state.settings) return;
  try {
    await applyAutoClockOuts();
    renderApp();
  } catch {
    renderApp();
  }
}, 30000);

init();
