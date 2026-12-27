import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/+esm";
import { OWNER_EMAIL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./config.js?v=20261228-1";
import { addDays, weekdayUtc, ymd } from "./holidays.js?v=20261228-1";
import {
  autoClockOutIso,
  dayIntervals,
  describeDay,
  eachDate,
  expectedMinutes,
  formatBalance,
  formatIntervalRange,
  formatMinutes,
  formatStockholmDate,
  formatStockholmTime,
  grossWorkedMinutes,
  isoToStockholmInput,
  lunchForEntry,
  openInterval,
  runningTotals,
  sortIntervals,
  stockholmLocalToIso,
  todayInStockholm,
  weekBounds,
  workedMinutes,
} from "./calc.js?v=20261228-1";

function bind(node, event, handler, options) {
  if (node) node.addEventListener(event, handler, options);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

const state = {
  session: null,
  settings: null,
  entries: [],
  monthCursor: todayInStockholm().slice(0, 7),
  editingDate: null,
  editingIntervals: [],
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
  intervalCount: document.getElementById("interval-count"),
  todayIntervals: document.getElementById("today-intervals"),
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
  editIntervals: document.getElementById("edit-intervals"),
  editTotal: document.getElementById("edit-total"),
  editLunch: document.getElementById("edit-lunch"),
  editNotes: document.getElementById("edit-notes"),
  editError: document.getElementById("edit-error"),
  editCancel: document.getElementById("edit-cancel"),
  editDeleteDay: document.getElementById("edit-delete-day"),
  editAddInterval: document.getElementById("edit-add-interval"),
};

function showError(node, message) {
  node.hidden = !message;
  node.textContent = message || "";
}

function normalizeEntry(entry) {
  if (!entry) return null;
  return {
    ...entry,
    work_intervals: sortIntervals(entry.work_intervals || []),
  };
}

function entriesByDate() {
  return Object.fromEntries(state.entries.map((entry) => [entry.work_date, normalizeEntry(entry)]));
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
  const { error } = await supabase.auth.signInWithPassword({ email: OWNER_EMAIL, password });
  if (error) throw error;
}

async function setupPassword(password) {
  const { data, error } = await supabase.auth.signUp({ email: OWNER_EMAIL, password });
  if (error) throw error;
  if (!data.session) await signIn(password);
}

async function fetchAll() {
  const [{ data: settings, error: settingsError }, { data: entries, error: entriesError }] = await Promise.all([
    supabase.from("settings").select("*").maybeSingle(),
    supabase
      .from("time_entries")
      .select("*, work_intervals(*)")
      .order("work_date", { ascending: true }),
  ]);
  if (settingsError) throw settingsError;
  if (entriesError) throw entriesError;
  if (!settings) throw new Error("Kunde inte läsa inställningar.");
  state.settings = settings;
  state.entries = (entries || []).map((entry) => normalizeEntry(entry));
  await applyAutoClockOuts();
}

async function applyAutoClockOuts() {
  const now = new Date();
  for (const entry of state.entries) {
    for (const interval of entry.work_intervals) {
      if (interval.clock_out) continue;
      const clockOut = autoClockOutIso(interval.clock_in, now);
      if (!clockOut) continue;
      const { data, error } = await supabase
        .from("work_intervals")
        .update({ clock_out: clockOut, auto_clocked_out: true })
        .eq("id", interval.id)
        .select("*")
        .maybeSingle();
      if (error) throw error;
      if (data) replaceInterval(entry.work_date, data);
    }
  }
}

function replaceInterval(workDate, interval) {
  state.entries = state.entries.map((entry) => {
    if (entry.work_date !== workDate) return entry;
    const next = entry.work_intervals.some((row) => row.id === interval.id)
      ? entry.work_intervals.map((row) => (row.id === interval.id ? interval : row))
      : [...entry.work_intervals, interval];
    return normalizeEntry({ ...entry, work_intervals: next });
  });
}

function replaceEntry(entry) {
  const normalized = normalizeEntry(entry);
  if (state.entries.some((row) => row.id === normalized.id)) {
    state.entries = state.entries.map((row) => (row.id === normalized.id ? normalized : row));
  } else {
    state.entries = [...state.entries, normalized].sort((a, b) => a.work_date.localeCompare(b.work_date));
  }
}

async function ensureDay(workDate) {
  const existing = entriesByDate()[workDate];
  if (existing) return existing;
  const { data, error } = await supabase
    .from("time_entries")
    .insert({
      user_id: state.session.user.id,
      work_date: workDate,
      lunch_minutes: state.settings.lunch_default_minutes,
      lunch_overridden: false,
    })
    .select("*, work_intervals(*)")
    .maybeSingle();
  if (error) throw error;
  replaceEntry(data);
  return normalizeEntry(data);
}

async function updateDayMeta(workDate, patch) {
  const day = await ensureDay(workDate);
  const { data, error } = await supabase
    .from("time_entries")
    .update(patch)
    .eq("id", day.id)
    .select("*, work_intervals(*)")
    .maybeSingle();
  if (error) throw error;
  replaceEntry(data);
  return normalizeEntry(data);
}

async function startInterval(workDate) {
  const day = await ensureDay(workDate);
  const sortIndex = day.work_intervals.length;
  const { data, error } = await supabase
    .from("work_intervals")
    .insert({
      entry_id: day.id,
      user_id: state.session.user.id,
      clock_in: new Date().toISOString(),
      sort_index: sortIndex,
    })
    .select("*")
    .maybeSingle();
  if (error) throw error;
  replaceEntry({ ...day, work_intervals: [...day.work_intervals, data] });
}

async function closeOpenInterval(workDate) {
  const day = entriesByDate()[workDate];
  const active = openInterval(day);
  if (!active) return;
  const { data, error } = await supabase
    .from("work_intervals")
    .update({ clock_out: new Date().toISOString(), auto_clocked_out: false })
    .eq("id", active.id)
    .select("*")
    .maybeSingle();
  if (error) throw error;
  replaceInterval(workDate, data);
}

function renderIntervalList(container, entry, now, { compact = false } = {}) {
  if (!container) return;
  const intervals = sortIntervals(dayIntervals(entry));
  container.innerHTML = "";
  if (!intervals.length) {
    const empty = document.createElement("li");
    empty.textContent = compact ? "Inga pass ännu" : "Inga arbetspass";
    container.appendChild(empty);
    return;
  }
  intervals.forEach((interval, index) => {
    const item = document.createElement("li");
    if (!interval.clock_out) item.classList.add("open");
    const label = document.createElement("strong");
    label.textContent = `Pass ${index + 1}`;
    const range = document.createElement("span");
    const suffix = interval.auto_clocked_out ? " · auto" : "";
    range.textContent = `${formatIntervalRange(interval)}${suffix}`;
    item.append(label, range);
    container.appendChild(item);
  });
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
  const lunch = lunchForEntry(entry, state.settings.lunch_default_minutes);
  const worked = workedMinutes(entry, now, state.settings.lunch_default_minutes);
  const active = openInterval(entry, now);
  const intervals = sortIntervals(dayIntervals(entry));

  els.todayKicker.textContent = formatStockholmDate(today, { weekday: "long", month: "long" });
  els.todayTitle.textContent = "Idag";
  els.dayBadge.textContent =
    kind.label || (expectedMinutes(today, state.settings) ? `Vardag · ${state.settings.weekday_hours} h` : "Ingen förväntad tid");
  els.dayBadge.className = `badge${kind.kind === "holiday" || kind.kind === "sunday" ? " holiday" : ""}`;

  if (!active) {
    els.liveStatus.textContent = intervals.length ? "Inte instämplad just nu" : "Inte instämplad";
    els.clockBtn.textContent = "Stämpla in";
    els.clockBtn.classList.remove("out");
    els.clockBtn.disabled = false;
  } else {
    els.liveStatus.textContent = active.auto_clocked_out
      ? `Utstämplad automatiskt ${formatStockholmTime(active.clock_out)}`
      : `Instämplad ${formatStockholmTime(active.clock_in)}`;
    els.clockBtn.textContent = active.clock_out ? "Stämpla in" : "Stämpla ut";
    els.clockBtn.classList.toggle("out", !active.clock_out);
    els.clockBtn.disabled = Boolean(active.clock_out);
  }

  els.liveWorked.textContent = formatMinutes(worked);
  els.intervalCount.textContent = intervals.length ? `${intervals.length} pass` : "";
  renderIntervalList(els.todayIntervals, entry, now, { compact: true });
  els.lunchToday.value = String(lunch);
  els.lunchSource.textContent = entry?.lunch_overridden
    ? "Manuellt ändrad"
    : `Standard ${state.settings.lunch_default_minutes} min`;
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
  const passCount = dayIntervals(entry).length;
    button.innerHTML = `<span class="day-num">${day}</span><span class="day-meta">${info.label || (minutes ? formatMinutes(minutes) : expected ? `${state.settings.weekday_hours} h` : "")}</span>`;
    if (minutes && info.label) {
      button.querySelector(".day-meta").textContent = `${info.label} · ${formatMinutes(minutes)}`;
    } else if (minutes) {
      button.querySelector(".day-meta").textContent = formatMinutes(minutes);
    } else if (passCount) {
      button.querySelector(".day-meta").textContent = `${passCount} pass`;
    }
    button.addEventListener("click", () => openEditor(dateStr));
    els.calendarGrid.appendChild(button);
  }
}

function newEditorInterval(dateStr, existing = null) {
  if (existing) {
    return {
      id: existing.id,
      clock_in: isoToStockholmInput(existing.clock_in).time,
      clock_out: existing.clock_out ? isoToStockholmInput(existing.clock_out).time : "",
      auto_clocked_out: existing.auto_clocked_out,
    };
  }
  return { id: null, clock_in: "", clock_out: "", auto_clocked_out: false };
}

function renderEditorIntervals(dateStr) {
  els.editIntervals.innerHTML = "";
  state.editingIntervals.forEach((interval, index) => {
    const row = document.createElement("div");
    row.className = "interval-row";
    row.innerHTML = `
      <div class="interval-row-fields">
        <label><span>In</span><input type="time" data-field="clock_in" value="${interval.clock_in || ""}" /></label>
        <label><span>Ut</span><input type="time" data-field="clock_out" value="${interval.clock_out || ""}" /></label>
        <button type="button" class="ghost" data-action="remove">Ta bort</button>
      </div>
    `;
    row.querySelector('[data-action="remove"]').addEventListener("click", () => {
      state.editingIntervals.splice(index, 1);
      renderEditorIntervals(dateStr);
    });
    row.querySelectorAll("input").forEach((input) => {
      input.addEventListener("change", () => {
        state.editingIntervals[index][input.dataset.field] = input.value;
        updateEditorTotal(dateStr);
      });
    });
    els.editIntervals.appendChild(row);
  });
  updateEditorTotal(dateStr);
}

function updateEditorTotal(dateStr) {
  const lunch = Number(els.editLunch.value || 0);
  let gross = 0;
  for (const interval of state.editingIntervals) {
    if (!interval.clock_in) continue;
    const clockIn = stockholmLocalToIso(dateStr, interval.clock_in);
    const clockOut = interval.clock_out ? stockholmLocalToIso(dateStr, interval.clock_out) : null;
    if (!clockOut) continue;
    let end = clockOut;
    if (end < clockIn) end = stockholmLocalToIso(addDays(dateStr, 1), interval.clock_out);
    gross += Math.max(0, new Date(end).getTime() - new Date(clockIn).getTime());
  }
  const net = Math.max(0, Math.round(gross / 60000) - lunch);
  els.editTotal.textContent = `Dagens total: ${formatMinutes(net)} (lunch ${lunch} min dras en gång)`;
}

function openEditor(dateStr) {
  state.editingDate = dateStr;
  const entry = entriesByDate()[dateStr];
  const info = describeDay(dateStr);
  els.editTitle.textContent = formatStockholmDate(dateStr, { weekday: "long", day: "numeric", month: "long" });
  els.editKind.textContent = info.label || "Vardag";
  state.editingIntervals = sortIntervals(dayIntervals(entry)).map((interval) => newEditorInterval(dateStr, interval));
  els.editLunch.value = String(entry ? lunchForEntry(entry, state.settings.lunch_default_minutes) : state.settings.lunch_default_minutes);
  els.editNotes.value = entry?.notes || "";
  renderEditorIntervals(dateStr);
  showError(els.editError, "");
  els.editDialog.showModal();
}

async function saveLunch(minutes, overridden = true) {
  const today = todayInStockholm();
  await updateDayMeta(today, {
    lunch_minutes: minutes,
    lunch_overridden: overridden,
    notes: els.todayNotes.value || null,
  });
  renderApp();
}

async function saveEditedDay() {
  const dateStr = state.editingDate;
  const intervals = state.editingIntervals.filter((interval) => interval.clock_in);
  for (const interval of intervals) {
    if (!interval.clock_in) continue;
    if (interval.clock_out && !interval.clock_in) throw new Error("Ange instämpling innan utstämpling.");
  }

  const day = await updateDayMeta(dateStr, {
    lunch_minutes: Number(els.editLunch.value || 0),
    lunch_overridden: true,
    notes: els.editNotes.value || null,
  });

  const keptIds = new Set();

  for (let index = 0; index < intervals.length; index += 1) {
    const draft = intervals[index];
    const clockIn = stockholmLocalToIso(dateStr, draft.clock_in);
    let clockOut = draft.clock_out ? stockholmLocalToIso(dateStr, draft.clock_out) : null;
    if (clockOut && clockOut < clockIn) {
      clockOut = stockholmLocalToIso(addDays(dateStr, 1), draft.clock_out);
    }

    if (draft.id) {
      keptIds.add(draft.id);
      const { data, error } = await supabase
        .from("work_intervals")
        .update({ clock_in: clockIn, clock_out: clockOut, auto_clocked_out: false, sort_index: index })
        .eq("id", draft.id)
        .select("*")
        .maybeSingle();
      if (error) throw error;
      replaceInterval(dateStr, data);
    } else {
      const { data, error } = await supabase
        .from("work_intervals")
        .insert({
          entry_id: day.id,
          user_id: state.session.user.id,
          clock_in: clockIn,
          clock_out: clockOut,
          auto_clocked_out: false,
          sort_index: index,
        })
        .select("*")
        .maybeSingle();
      if (error) throw error;
      replaceInterval(dateStr, data);
    }
  }

  for (const interval of day.work_intervals) {
    if (!keptIds.has(interval.id)) {
      const { error } = await supabase.from("work_intervals").delete().eq("id", interval.id);
      if (error) throw error;
    }
  }

  const { data: refreshed, error } = await supabase
    .from("time_entries")
    .select("*, work_intervals(*)")
    .eq("id", day.id)
    .maybeSingle();
  if (error) throw error;

  if (!intervals.length && !els.editNotes.value) {
    await supabase.from("time_entries").delete().eq("id", day.id);
    state.entries = state.entries.filter((row) => row.id !== day.id);
  } else {
    replaceEntry(refreshed);
  }
}

async function bootApp() {
  await fetchAll();
  renderApp();
}

bind(els.gateForm, "submit", async (event) => {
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

bind(els.logout, "click", async () => {
  await supabase.auth.signOut();
  state.session = null;
  state.settings = null;
  state.entries = [];
  els.password.value = "";
  els.confirm.value = "";
  await loadSetupFlag();
  renderGate();
});

bind(els.clockBtn, "click", async () => {
  const today = todayInStockholm();
  try {
    const active = openInterval(todayEntry());
    if (!active) {
      await startInterval(today);
    } else if (!active.clock_out) {
      await closeOpenInterval(today);
    }
    await fetchAll();
    renderApp();
  } catch (error) {
    alert(error.message);
  }
});

bind(els.lunchChips, "click", async (event) => {
  const button = event.target.closest("button[data-lunch]");
  if (!button) return;
  try {
    await saveLunch(Number(button.dataset.lunch), true);
  } catch (error) {
    alert(error.message);
  }
});

bind(els.lunchToday, "change", async () => {
  try {
    await saveLunch(Number(els.lunchToday.value || 0), true);
  } catch (error) {
    alert(error.message);
  }
});

bind(els.saveToday, "click", async () => {
  try {
    await updateDayMeta(todayInStockholm(), {
      notes: els.todayNotes.value || null,
      lunch_minutes: Number(els.lunchToday.value || state.settings.lunch_default_minutes),
      lunch_overridden: true,
    });
    renderApp();
  } catch (error) {
    alert(error.message);
  }
});

bind(els.prevMonth, "click", () => {
  const [year, month] = state.monthCursor.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 2, 1));
  state.monthCursor = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
  renderCalendar(new Date());
});

bind(els.nextMonth, "click", () => {
  const [year, month] = state.monthCursor.split("-").map(Number);
  const date = new Date(Date.UTC(year, month, 1));
  state.monthCursor = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
  renderCalendar(new Date());
});

bind(els.settingsForm, "submit", async (event) => {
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
    await updateDayMeta(today.work_date, { lunch_minutes: nextDefault });
  }
  renderApp();
});

bind(els.editCancel, "click", () => els.editDialog?.close());

bind(els.editAddInterval, "click", () => {
  state.editingIntervals.push(newEditorInterval(state.editingDate));
  renderEditorIntervals(state.editingDate);
});

bind(els.editDeleteDay, "click", async () => {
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

bind(els.editLunch, "change", () => updateEditorTotal(state.editingDate));

bind(els.editForm, "submit", async (event) => {
  event.preventDefault();
  try {
    await saveEditedDay();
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