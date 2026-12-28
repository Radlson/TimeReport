import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/+esm";
import { DEV_SKIP_AUTH, OWNER_EMAIL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./config.js?v=20261228-16";
import { weekdayUtc, ymd } from "./holidays.js?v=20261228-16";
import {
  autoClockOutDurationMinutes,
  calendarDayMeta,
  canManualClockOut,
  dayIntervals,
  describeDay,
  eachDate,
  expectedMinutes,
  findOpenRecord,
  formatBalance,
  formatHoursDecimal,
  formatRecordHours,
  formatRecordStart,
  formatStockholmDate,
  isoToStockholmInput,
  lunchForEntry,
  parseHoursInput,
  recordGrossMinutes,
  runningTotals,
  sortIntervals,
  stockholmLocalToIso,
  todayInStockholm,
  weekBounds,
  workedMinutes,
} from "./calc.js?v=20261228-16";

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
  activeTab: "today",
  focusRecordId: null,
  ownerId: null,
};

function currentUserId() {
  return state.ownerId || state.session?.user?.id || null;
}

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
  layout: document.getElementById("layout"),
  mobileTabs: document.getElementById("mobile-tabs"),
  logout: document.getElementById("logout"),
  balanceValue: document.getElementById("balance-value"),
  todayKicker: document.getElementById("today-kicker"),
  todayTitle: document.getElementById("today-title"),
  dayBadge: document.getElementById("day-badge"),
  liveStatus: document.getElementById("live-status"),
  liveWorked: document.getElementById("live-worked"),
  clockBtn: document.getElementById("clock-btn"),
  manualBtn: document.getElementById("manual-btn"),
  manualForm: document.getElementById("manual-form"),
  manualHours: document.getElementById("manual-hours"),
  manualError: document.getElementById("manual-error"),
  manualCancel: document.getElementById("manual-cancel"),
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
      if (interval.duration_minutes != null || !interval.started_at) continue;
      const duration = autoClockOutDurationMinutes(interval.started_at, now);
      if (duration == null) continue;
      const { data, error } = await supabase
        .from("work_intervals")
        .update({ duration_minutes: duration, auto_closed: true })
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
      user_id: currentUserId(),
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
  if (findOpenRecord(state.entries)) {
    throw new Error("Ett pass är redan öppet. Stämpla ut först.");
  }
  const day = await ensureDay(workDate);
  const sortIndex = day.work_intervals.length;
  const { data, error } = await supabase
    .from("work_intervals")
    .insert({
      entry_id: day.id,
      user_id: currentUserId(),
      started_at: new Date().toISOString(),
      sort_index: sortIndex,
    })
    .select("*")
    .maybeSingle();
  if (error) throw error;
  replaceEntry({ ...day, work_intervals: [...day.work_intervals, data] });
}

async function addManualHours(workDate, hoursValue) {
  const minutes = parseHoursInput(hoursValue);
  if (minutes == null || minutes <= 0) {
    throw new Error("Ange hur många timmar som ska läggas till.");
  }
  const day = await ensureDay(workDate);
  const { data, error } = await supabase
    .from("work_intervals")
    .insert({
      entry_id: day.id,
      user_id: currentUserId(),
      started_at: new Date().toISOString(),
      duration_minutes: minutes,
      sort_index: day.work_intervals.length,
    })
    .select("*")
    .maybeSingle();
  if (error) throw error;
  replaceEntry({ ...day, work_intervals: [...day.work_intervals, data] });
}

async function closeOpenInterval() {
  const open = findOpenRecord(state.entries);
  if (!open?.interval?.started_at) return;
  const now = new Date();
  if (!canManualClockOut(open.interval, now)) {
    throw new Error("Pass äldre än 12 timmar avslutas automatiskt.");
  }
  const duration_minutes = recordGrossMinutes(open.interval, now);
  const { data, error } = await supabase
    .from("work_intervals")
    .update({ duration_minutes, auto_closed: false })
    .eq("id", open.interval.id)
    .select("*")
    .maybeSingle();
  if (error) throw error;
  replaceInterval(open.entry.work_date, data);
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
    item.tabIndex = 0;
    item.setAttribute("role", "button");
    item.dataset.recordId = interval.id || "";
    if (interval.started_at && interval.duration_minutes == null) item.classList.add("open");
    const label = document.createElement("span");
    label.className = "record-start";
    label.textContent = `${formatRecordStart(interval)}`;
    const range = document.createElement("strong");
    range.className = "record-hours";
    const suffix = interval.auto_closed ? " · auto" : "";
    range.textContent = `${formatRecordHours(interval, now)}${suffix}`;
    item.append(label, range);
    const openRecord = () => openEditor(todayInStockholm(), interval.id);
    item.addEventListener("click", openRecord);
    item.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openRecord();
      }
    });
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
  const open = findOpenRecord(state.entries);
  const active = open?.interval || null;
  const intervals = sortIntervals(dayIntervals(entry));

  els.todayKicker.textContent = formatStockholmDate(today, { weekday: "long", month: "long" });
  els.todayTitle.textContent = "Idag";
  els.dayBadge.textContent =
    kind.label || (expectedMinutes(today, state.settings) ? `Vardag · ${state.settings.weekday_hours} h` : "Ingen förväntad tid");
  els.dayBadge.className = `badge${kind.kind === "holiday" || kind.kind === "sunday" || kind.kind === "eve" ? " holiday" : ""}`;

  if (!active) {
    els.liveStatus.textContent = intervals.length ? "Inte instämplad just nu" : "Inte instämplad";
    els.clockBtn.textContent = "Stämpla in";
    els.clockBtn.classList.remove("out");
    els.clockBtn.disabled = false;
  } else {
    const running = formatRecordHours(active, now);
    els.liveStatus.textContent = active.auto_closed
      ? "Pass avslutat automatiskt efter 12 h"
      : `Pågående pass från ${formatRecordStart(active)} · ${running}`;
    els.clockBtn.textContent = "Stämpla ut";
    els.clockBtn.classList.add("out");
    els.clockBtn.disabled = !canManualClockOut(active, now);
  }

  els.liveWorked.textContent = `${formatHoursDecimal(worked)} h`;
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
  const roundedBalance = Math.round(totals.balance);
  els.balanceValue.classList.toggle("balance-pos", roundedBalance > 0);
  els.balanceValue.classList.toggle("balance-neg", roundedBalance < 0);
  els.balanceValue.classList.toggle("balance-zero", roundedBalance === 0);
  els.statWorked.textContent = `${formatHoursDecimal(totals.worked)} h`;
  els.statExpected.textContent = `${formatHoursDecimal(totals.expected)} h`;

  const { monday, sunday } = weekBounds(today);
  let weekWorked = 0;
  els.weekList.innerHTML = "";
  for (const dateStr of eachDate(monday, sunday)) {
    const dayEntry = entriesByDate()[dateStr];
    const minutes = workedMinutes(dayEntry, now, state.settings.lunch_default_minutes);
    weekWorked += minutes;
    const item = document.createElement("li");
    const info = describeDay(dateStr);
    if (info.kind === "holiday" || info.kind === "sunday" || info.kind === "eve") item.classList.add("holiday");
    item.tabIndex = 0;
    item.setAttribute("role", "button");
    item.innerHTML = `<span>${formatStockholmDate(dateStr, { weekday: "short", month: "short" })}</span><span>${info.label || ""}</span><strong>${formatHoursDecimal(minutes)} h</strong>`;
    const openDay = () => openEditor(dateStr);
    item.addEventListener("click", openDay);
    item.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openDay();
      }
    });
    els.weekList.appendChild(item);
  }
  els.statWeek.textContent = `${formatHoursDecimal(weekWorked)} h`;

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
    if (info.kind === "holiday" || info.kind === "sunday" || info.kind === "eve") button.classList.add("holiday");
    const entry = entriesByDate()[dateStr];
    const meta = document.createElement("span");
    meta.className = "day-meta";
    const display = calendarDayMeta(dateStr, entry, state.settings, today, now);

    if (info.label) button.title = info.label;
    if (display.mode === "expected") {
      meta.classList.add("expected");
      meta.textContent = formatHoursDecimal(display.minutes);
    } else if (display.mode === "balance") {
      meta.textContent = formatHoursDecimal(display.minutes, { signed: true });
      if (display.minutes > 0) meta.classList.add("balance-pos");
      else if (display.minutes < 0) meta.classList.add("balance-neg");
      else meta.classList.add("balance-zero");
    } else {
      meta.textContent = formatHoursDecimal(display.minutes);
    }

    button.innerHTML = `<span class="day-num">${day}</span>`;
    button.appendChild(meta);
    button.addEventListener("click", () => openEditor(dateStr));
    els.calendarGrid.appendChild(button);
  }
}

function hoursFromRecord(record, now = new Date()) {
  if (record.duration_minutes != null) {
    return formatHoursDecimal(record.duration_minutes);
  }
  if (record.started_at && record.duration_minutes == null) {
    return "";
  }
  return "";
}

function newEditorInterval(existing = null, now = new Date()) {
  if (existing) {
    const open = Boolean(existing.started_at && existing.duration_minutes == null);
    return {
      id: existing.id,
      started_at: existing.started_at,
      startTime: existing.started_at ? isoToStockholmInput(existing.started_at).time : "",
      open,
      hours: open ? "" : hoursFromRecord(existing, now),
      auto_closed: existing.auto_closed,
    };
  }
  return { id: null, started_at: null, startTime: "", open: false, hours: "", auto_closed: false };
}

function renderEditorIntervals(dateStr) {
  els.editIntervals.innerHTML = "";
  state.editingIntervals.forEach((interval, index) => {
    const row = document.createElement("div");
    row.className = "interval-row";
    if (interval.id) row.dataset.recordId = interval.id;
    if (state.focusRecordId && interval.id === state.focusRecordId) row.classList.add("focus-record");
    row.innerHTML = `
      <div class="interval-row-fields">
        <label><span>Start</span><input type="time" data-field="startTime" value="${interval.startTime || ""}" /></label>
        <label><span>Timmar</span><input type="number" min="0" step="any" inputmode="decimal" data-field="hours" value="${interval.hours}" ${interval.open ? 'placeholder="pågår"' : ""} /></label>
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
        updateEditorTotal();
      });
    });
    els.editIntervals.appendChild(row);
  });
  updateEditorTotal();
}

function updateEditorTotal() {
  const lunch = Number(els.editLunch.value || 0);
  const now = new Date();
  let gross = 0;
  for (const interval of state.editingIntervals) {
    if (interval.open && parseHoursInput(interval.hours) == null) {
      gross += recordGrossMinutes({ started_at: interval.started_at, duration_minutes: null }, now);
      continue;
    }
    const minutes = parseHoursInput(interval.hours);
    if (minutes != null) gross += minutes;
  }
  const net = Math.max(0, gross - lunch);
  els.editTotal.textContent = `Dagens total: ${formatHoursDecimal(net)} h (lunch ${lunch} min dras en gång)`;
}

function openEditor(dateStr, recordId = null) {
  state.editingDate = dateStr;
  state.focusRecordId = recordId;
  const entry = entriesByDate()[dateStr];
  const info = describeDay(dateStr);
  els.editTitle.textContent = formatStockholmDate(dateStr, { weekday: "long", day: "numeric", month: "long" });
  els.editKind.textContent = info.label || "Vardag";
  state.editingIntervals = sortIntervals(dayIntervals(entry)).map((interval) => newEditorInterval(interval, new Date()));
  els.editLunch.value = String(entry ? lunchForEntry(entry, state.settings.lunch_default_minutes) : state.settings.lunch_default_minutes);
  els.editNotes.value = entry?.notes || "";
  renderEditorIntervals(dateStr);
  showError(els.editError, "");
  els.editDialog.showModal();
  const focused = recordId ? els.editIntervals.querySelector(`[data-record-id="${recordId}"] input[data-field="hours"]`) : null;
  focused?.focus();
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

function draftHasData(draft) {
  if (draft.open) return true;
  if (draft.id && draft.hours !== "") return true;
  const minutes = parseHoursInput(draft.hours);
  return minutes != null && minutes > 0;
}

async function saveEditedDay() {
  const dateStr = state.editingDate;
  const drafts = state.editingIntervals.filter(draftHasData);

  const day = await updateDayMeta(dateStr, {
    lunch_minutes: Number(els.editLunch.value || 0),
    lunch_overridden: true,
    notes: els.editNotes.value || null,
  });

  const keptIds = new Set();

  for (let index = 0; index < drafts.length; index += 1) {
    const draft = drafts[index];
    let started_at = draft.startTime ? stockholmLocalToIso(dateStr, draft.startTime) : null;
    let duration_minutes = null;
    let auto_closed = draft.auto_closed || false;

    if (draft.open && parseHoursInput(draft.hours) == null) {
      if (!started_at) throw new Error("Ett pågående pass behöver en starttid.");
      duration_minutes = null;
    } else {
      const minutes = parseHoursInput(draft.hours);
      if (minutes == null) throw new Error("Ange timmar för varje pass.");
      duration_minutes = minutes;
      auto_closed = false;
    }

    const payload = {
      started_at,
      duration_minutes,
      auto_closed,
      sort_index: index,
    };

    if (draft.id) {
      keptIds.add(draft.id);
      const { data, error } = await supabase
        .from("work_intervals")
        .update(payload)
        .eq("id", draft.id)
        .select("*")
        .maybeSingle();
      if (error) throw error;
      replaceInterval(dateStr, data);
    } else {
      if (duration_minutes == null) throw new Error("Nya pass behöver timmar.");
      const { data, error } = await supabase
        .from("work_intervals")
        .insert({
          entry_id: day.id,
          user_id: currentUserId(),
          ...payload,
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

  if (!drafts.length && !els.editNotes.value) {
    await supabase.from("time_entries").delete().eq("id", day.id);
    state.entries = state.entries.filter((row) => row.id !== day.id);
  } else {
    replaceEntry(refreshed);
  }
}

async function bootApp() {
  if (els.logout) els.logout.hidden = Boolean(DEV_SKIP_AUTH);
  await fetchAll();
  renderApp();
}

async function loadOwnerId() {
  const { data, error } = await supabase.from("app_owner").select("user_id").maybeSingle();
  if (error) throw error;
  if (!data?.user_id) throw new Error("Kunde inte läsa ägaren.");
  state.ownerId = data.user_id;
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

bind(els.manualBtn, "click", () => {
  if (!els.manualForm) return;
  els.manualForm.hidden = false;
  showError(els.manualError, "");
  if (els.manualHours) {
    els.manualHours.value = "";
    els.manualHours.focus();
  }
});

bind(els.manualCancel, "click", () => {
  if (els.manualForm) els.manualForm.hidden = true;
  showError(els.manualError, "");
});

bind(els.manualForm, "submit", async (event) => {
  event.preventDefault();
  showError(els.manualError, "");
  try {
    await addManualHours(todayInStockholm(), els.manualHours.value);
    els.manualForm.hidden = true;
    els.manualHours.value = "";
    await fetchAll();
    renderApp();
  } catch (error) {
    showError(els.manualError, error.message);
  }
});

bind(els.clockBtn, "click", async () => {
  const today = todayInStockholm();
  try {
    const active = findOpenRecord(state.entries)?.interval;
    if (!active) {
      await startInterval(today);
    } else if (canManualClockOut(active, new Date())) {
      await closeOpenInterval();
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
    .eq("user_id", currentUserId())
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
  state.editingIntervals.push(newEditorInterval());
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

bind(els.editLunch, "change", () => updateEditorTotal());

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

const TAB_ORDER = ["today", "overview", "calendar", "settings"];

function isMobileLayout() {
  return window.matchMedia("(max-width: 959px)").matches;
}

function setActiveTab(tab) {
  if (!TAB_ORDER.includes(tab)) return;
  state.activeTab = tab;
  if (els.layout) els.layout.dataset.activeTab = tab;
  els.mobileTabs?.querySelectorAll("button[data-tab]").forEach((button) => {
    const active = button.dataset.tab === tab;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
}

function shiftTab(delta) {
  const index = TAB_ORDER.indexOf(state.activeTab);
  const next = TAB_ORDER[index + delta];
  if (next) setActiveTab(next);
}

function bindMobileTabs() {
  bind(els.mobileTabs, "click", (event) => {
    const button = event.target.closest("button[data-tab]");
    if (button) setActiveTab(button.dataset.tab);
  });

  let startX = 0;
  let startY = 0;
  let tracking = false;

  bind(els.app, "touchstart", (event) => {
    if (!isMobileLayout() || els.editDialog?.open) return;
    const touch = event.changedTouches[0];
    startX = touch.clientX;
    startY = touch.clientY;
    tracking = true;
  }, { passive: true });

  bind(els.app, "touchend", (event) => {
    if (!tracking || !isMobileLayout() || els.editDialog?.open) {
      tracking = false;
      return;
    }
    tracking = false;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;
    if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.25) return;
    if (dx < 0) shiftTab(1);
    else shiftTab(-1);
  }, { passive: true });

  setActiveTab(state.activeTab);
}

function keyboardInset() {
  const viewport = window.visualViewport;
  if (!viewport) return 0;
  return Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
}

function syncKeyboardInset() {
  document.documentElement.style.setProperty("--keyboard-inset", `${keyboardInset()}px`);
}

function revealAboveKeyboard(target) {
  if (!target) return;
  const run = () => {
    syncKeyboardInset();
    target.scrollIntoView({ block: "nearest", inline: "nearest" });
    const viewport = window.visualViewport;
    if (!viewport) return;
    const rect = target.getBoundingClientRect();
    const visibleBottom = viewport.offsetTop + viewport.height - 8;
    if (rect.bottom > visibleBottom) {
      window.scrollBy(0, rect.bottom - visibleBottom);
    }
    if (rect.top < viewport.offsetTop + 8) {
      window.scrollBy(0, rect.top - viewport.offsetTop - 8);
    }
  };
  run();
  setTimeout(run, 80);
  setTimeout(run, 280);
}

function bindTodayKeyboard() {
  const lunchBlock = document.querySelector(".lunch-block");
  bind(els.lunchToday, "focus", () => revealAboveKeyboard(lunchBlock || els.lunchToday));
  bind(els.todayNotes, "focus", () => {
    revealAboveKeyboard(els.todayNotes);
    revealAboveKeyboard(els.saveToday);
  });
  window.visualViewport?.addEventListener("resize", () => {
    syncKeyboardInset();
    if (document.activeElement === els.lunchToday) revealAboveKeyboard(lunchBlock || els.lunchToday);
    if (document.activeElement === els.todayNotes) {
      revealAboveKeyboard(els.todayNotes);
      revealAboveKeyboard(els.saveToday);
    }
  });
  window.visualViewport?.addEventListener("scroll", syncKeyboardInset);
}

async function init() {
  bindMobileTabs();
  bindTodayKeyboard();
  try {
    if (DEV_SKIP_AUTH) {
      await loadOwnerId();
      await bootApp();
      return;
    }
    await loadSetupFlag();
    const { data } = await supabase.auth.getSession();
    if (data.session) {
      state.session = data.session;
      await bootApp();
    } else {
      renderGate();
    }
  } catch (error) {
    if (DEV_SKIP_AUTH) {
      els.gate.hidden = true;
      els.app.hidden = false;
      alert(error.message);
      return;
    }
    renderGate();
    showError(els.gateError, error.message);
  }
}

setInterval(async () => {
  if ((!DEV_SKIP_AUTH && !state.session) || !state.settings) return;
  try {
    await applyAutoClockOuts();
    renderApp();
  } catch {
    renderApp();
  }
}, 30000);

init();