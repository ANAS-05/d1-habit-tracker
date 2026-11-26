const state = {
  habits: [],
  selectedHabitId: null,
  selectedDetails: null,
  lastSubmission: null,
  selectedDate: "",
  calendarYear: 0,
  calendarMonth: 0,
  calendarOpen: false,
};

const el = {
  createForm: document.getElementById("create-habit-form"),
  newTitleInput: document.getElementById("new-habit-title"),
  habitCount: document.getElementById("habit-count"),
  habitList: document.getElementById("habit-list"),
  sidebarEmpty: document.getElementById("sidebar-empty"),
  workspaceEmpty: document.getElementById("workspace-empty"),
  workspaceContent: document.getElementById("workspace-content"),
  detailTitle: document.getElementById("detail-title"),
  detailCurrentStreak: document.getElementById("detail-current-streak"),
  detailBestStreak: document.getElementById("detail-best-streak"),
  detailLastDate: document.getElementById("detail-last-date"),
  refreshBtn: document.getElementById("refresh-habit-btn"),
  cadenceRange: document.getElementById("cadence-range"),
  cadenceStrip: document.getElementById("cadence-strip"),
  completeForm: document.getElementById("complete-form"),
  datePicker: document.getElementById("date-picker"),
  dateTrigger: document.getElementById("date-trigger"),
  dateTriggerText: document.getElementById("date-trigger-text"),
  datePopover: document.getElementById("date-popover"),
  calPrev: document.getElementById("cal-prev"),
  calNext: document.getElementById("cal-next"),
  calMonthLabel: document.getElementById("cal-month-label"),
  calGrid: document.getElementById("cal-grid"),
  calToday: document.getElementById("cal-today"),
  calClose: document.getElementById("cal-close"),
  logNoteInput: document.getElementById("log-note"),
  feedbackBanner: document.getElementById("feedback-banner"),
  feedbackText: document.getElementById("feedback-text"),
  replayBtn: document.getElementById("replay-btn"),
  logCount: document.getElementById("log-count"),
  logsEmpty: document.getElementById("logs-empty"),
  logList: document.getElementById("log-list"),
};

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function todayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function toIsoDate(year, monthIndex, day) {
  const dt = new Date(Date.UTC(year, monthIndex, day));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDaysToIso(isoDate, deltaDays) {
  const [y, m, d] = isoDate.split("-").map(Number);
  return toIsoDate(y, m - 1, d + deltaDays);
}

function formatTriggerDate(isoDate) {
  const [y, m, d] = isoDate.split("-").map(Number);
  return `${SHORT_MONTHS[m - 1]} ${d}, ${y}`;
}

function formatDaysLabel(count) {
  return `${count} ${count === 1 ? "day" : "days"}`;
}

async function apiJson(url, options = {}) {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

function showFeedback(type, message, canReplay = false) {
  el.feedbackBanner.hidden = false;
  el.feedbackBanner.className = `feedback ${type}`;
  el.feedbackText.textContent = message;
  el.replayBtn.hidden = !canReplay;
}

function clearFeedback() {
  el.feedbackBanner.hidden = true;
  el.feedbackText.textContent = "";
  el.replayBtn.hidden = true;
}

function setSelectedDate(isoDate, syncMonth = true) {
  state.selectedDate = isoDate;
  el.dateTriggerText.textContent = formatTriggerDate(isoDate);
  if (syncMonth) {
    const [y, m] = isoDate.split("-").map(Number);
    state.calendarYear = y;
    state.calendarMonth = m - 1;
  }
  if (state.calendarOpen) {
    renderCalendar();
  }
}

function openCalendar() {
  const [y, m] = state.selectedDate.split("-").map(Number);
  state.calendarYear = y;
  state.calendarMonth = m - 1;
  state.calendarOpen = true;
  el.datePopover.hidden = false;
  el.dateTrigger.setAttribute("aria-expanded", "true");
  renderCalendar();
}

function closeCalendar() {
  state.calendarOpen = false;
  el.datePopover.hidden = true;
  el.dateTrigger.setAttribute("aria-expanded", "false");
}

function renderCalendar() {
  const year = state.calendarYear;
  const month = state.calendarMonth;
  el.calMonthLabel.textContent = `${MONTH_NAMES[month]} ${year}`;
  el.calGrid.innerHTML = "";

  const firstWeekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const totalCells = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;

  const today = todayIsoDate();
  const loggedDates = new Set(
    (state.selectedDetails?.logs || []).map((log) => log.log_date),
  );

  for (let i = 0; i < totalCells; i++) {
    const dayNum = i - firstWeekday + 1;
    const cellIso = toIsoDate(year, month, dayNum);
    const cellDate = new Date(Date.UTC(year, month, dayNum));
    const isOutside = cellDate.getUTCMonth() !== month;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cal-day";
    btn.textContent = String(cellDate.getUTCDate());
    btn.setAttribute("aria-label", cellIso);

    if (isOutside) btn.classList.add("is-outside");
    if (cellIso === today) btn.classList.add("is-today");
    if (cellIso === state.selectedDate) {
      btn.classList.add("is-selected");
      btn.setAttribute("aria-pressed", "true");
    }
    if (loggedDates.has(cellIso)) btn.classList.add("is-logged");

    btn.addEventListener("click", () => {
      setSelectedDate(cellIso);
      closeCalendar();
    });

    el.calGrid.appendChild(btn);
  }
}

function renderSidebar() {
  el.habitCount.textContent = String(state.habits.length);
  el.habitList.innerHTML = "";
  el.sidebarEmpty.hidden = state.habits.length > 0;

  for (const habit of state.habits) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "habit-item-btn";
    btn.setAttribute(
      "aria-current",
      habit.id === state.selectedHabitId ? "true" : "false",
    );

    const titleSpan = document.createElement("span");
    titleSpan.className = "habit-item-title";
    titleSpan.textContent = habit.title;

    const streakSpan = document.createElement("span");
    streakSpan.className = "habit-item-streak";
    streakSpan.textContent = `${habit.current_streak}d`;

    btn.append(titleSpan, streakSpan);
    btn.addEventListener("click", () => selectHabit(habit.id));
    li.appendChild(btn);
    el.habitList.appendChild(li);
  }
}

function renderCadenceStrip(logs) {
  const completedDates = new Set(logs.map((log) => log.log_date));
  const today = todayIsoDate();
  const anchor =
    logs.length > 0 && logs[0].log_date > today ? logs[0].log_date : today;
  const start = addDaysToIso(anchor, -20);

  el.cadenceRange.textContent = `${start} to ${anchor}`;
  el.cadenceStrip.innerHTML = "";

  for (let i = 0; i < 21; i++) {
    const dayIso = addDaysToIso(start, i);
    const cell = document.createElement("div");
    cell.className = "cadence-cell";
    cell.setAttribute("role", "listitem");
    if (completedDates.has(dayIso)) {
      cell.classList.add("done");
    }
    if (dayIso === today) {
      cell.classList.add("today");
    }
    cell.title = completedDates.has(dayIso)
      ? `${dayIso}: completed`
      : `${dayIso}: not logged`;
    cell.textContent = dayIso.slice(8, 10);
    el.cadenceStrip.appendChild(cell);
  }
}

function renderWorkspace() {
  if (!state.selectedDetails) {
    el.workspaceEmpty.hidden = false;
    el.workspaceContent.hidden = true;
    return;
  }

  const { habit, logs } = state.selectedDetails;
  el.workspaceEmpty.hidden = true;
  el.workspaceContent.hidden = false;

  el.detailTitle.textContent = habit.title;
  el.detailCurrentStreak.textContent = formatDaysLabel(habit.current_streak);
  el.detailBestStreak.textContent = formatDaysLabel(habit.best_streak);
  el.detailLastDate.textContent = habit.last_logged_date || "Never";

  renderCadenceStrip(logs);

  el.logCount.textContent = `${logs.length} ${logs.length === 1 ? "log" : "logs"}`;
  el.logsEmpty.hidden = logs.length > 0;
  el.logList.innerHTML = "";

  for (const log of logs) {
    const li = document.createElement("li");
    li.className = "log-row";

    const main = document.createElement("div");
    main.className = "log-main";

    const dateSpan = document.createElement("span");
    dateSpan.className = "log-date";
    dateSpan.textContent = log.log_date;

    const noteSpan = document.createElement("span");
    noteSpan.className = "log-note";
    noteSpan.textContent = log.note ? log.note : "No note";

    main.append(dateSpan, noteSpan);

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn btn-danger-ghost";
    delBtn.textContent = "Delete log";
    delBtn.addEventListener("click", () => handleDeleteLog(habit.id, log.id));

    li.append(main, delBtn);
    el.logList.appendChild(li);
  }

  if (state.calendarOpen) {
    renderCalendar();
  }
}

async function loadHabits(preferredHabitId = null) {
  const res = await apiJson("/habits");
  if (!res.ok) {
    showFeedback("error", res.data.error || "Failed to load habits.");
    return;
  }

  state.habits = res.data.habits || [];
  const nextId =
    preferredHabitId && state.habits.some((h) => h.id === preferredHabitId)
      ? preferredHabitId
      : state.selectedHabitId &&
          state.habits.some((h) => h.id === state.selectedHabitId)
        ? state.selectedHabitId
        : state.habits[0]?.id || null;

  state.selectedHabitId = nextId;
  renderSidebar();

  if (nextId) {
    await loadHabitDetails(nextId);
  } else {
    state.selectedDetails = null;
    renderWorkspace();
  }
}

async function loadHabitDetails(habitId) {
  const res = await apiJson(`/habits/${encodeURIComponent(habitId)}`);
  if (!res.ok) {
    showFeedback("error", res.data.error || "Could not load habit details.");
    return;
  }

  state.selectedDetails = res.data;
  state.habits = state.habits.map((h) =>
    h.id === res.data.habit.id ? res.data.habit : h,
  );
  renderSidebar();
  renderWorkspace();
}

async function selectHabit(habitId) {
  state.selectedHabitId = habitId;
  state.lastSubmission = null;
  clearFeedback();
  closeCalendar();
  renderSidebar();
  await loadHabitDetails(habitId);
}

async function submitCompletion(payload) {
  const res = await apiJson(
    `/habits/${encodeURIComponent(payload.habitId)}/complete`,
    {
      method: "POST",
      body: JSON.stringify({
        logDate: payload.logDate,
        idempotencyKey: payload.idempotencyKey,
        ...(payload.note ? { note: payload.note } : {}),
      }),
    },
  );

  if (!res.ok) {
    showFeedback(
      "error",
      res.data.error || `Request failed (${res.status}).`,
      false,
    );
    return;
  }

  state.lastSubmission = payload;
  if (res.data.idempotentReplay) {
    showFeedback(
      "replay",
      `Idempotent replay (HTTP 200): ${payload.logDate} was already recorded under this key; streak stayed at ${formatDaysLabel(res.data.habit.current_streak)}.`,
      true,
    );
  } else {
    showFeedback(
      "success",
      `Marked ${payload.logDate} complete. Current streak: ${formatDaysLabel(res.data.habit.current_streak)}.`,
      true,
    );
    el.logNoteInput.value = "";
  }

  await loadHabitDetails(payload.habitId);
}

async function handleDeleteLog(habitId, logId) {
  const res = await apiJson(
    `/habits/${encodeURIComponent(habitId)}/logs/${encodeURIComponent(logId)}`,
    { method: "DELETE" },
  );

  if (!res.ok) {
    showFeedback("error", res.data.error || "Failed to delete log.");
    return;
  }

  state.lastSubmission = null;
  showFeedback(
    "success",
    `Deleted ${res.data.deletedLog.log_date}. Recalculated streak: ${formatDaysLabel(res.data.habit.current_streak)} (best: ${formatDaysLabel(res.data.habit.best_streak)}).`,
    false,
  );
  await loadHabitDetails(habitId);
}

el.dateTrigger.addEventListener("click", () => {
  if (state.calendarOpen) {
    closeCalendar();
  } else {
    openCalendar();
  }
});

el.calPrev.addEventListener("click", () => {
  state.calendarMonth -= 1;
  if (state.calendarMonth < 0) {
    state.calendarMonth = 11;
    state.calendarYear -= 1;
  }
  renderCalendar();
});

el.calNext.addEventListener("click", () => {
  state.calendarMonth += 1;
  if (state.calendarMonth > 11) {
    state.calendarMonth = 0;
    state.calendarYear += 1;
  }
  renderCalendar();
});

el.calToday.addEventListener("click", () => {
  setSelectedDate(todayIsoDate());
  closeCalendar();
});

el.calClose.addEventListener("click", () => closeCalendar());

document.addEventListener("click", (event) => {
  if (state.calendarOpen && !el.datePicker.contains(event.target)) {
    closeCalendar();
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && state.calendarOpen) {
    closeCalendar();
    el.dateTrigger.focus();
  }
});

el.createForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const title = el.newTitleInput.value.trim();
  if (!title) {
    el.newTitleInput.focus();
    return;
  }

  const res = await apiJson("/habits", {
    method: "POST",
    body: JSON.stringify({ title }),
  });

  if (!res.ok) {
    showFeedback("error", res.data.error || "Could not create habit.");
    return;
  }

  el.newTitleInput.value = "";
  clearFeedback();
  await loadHabits(res.data.habit.id);
});

el.completeForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!state.selectedHabitId) return;

  await submitCompletion({
    habitId: state.selectedHabitId,
    logDate: state.selectedDate,
    idempotencyKey: crypto.randomUUID(),
    note: el.logNoteInput.value.trim(),
  });
});

el.replayBtn.addEventListener("click", async () => {
  if (!state.lastSubmission) return;
  await submitCompletion(state.lastSubmission);
});

el.refreshBtn.addEventListener("click", async () => {
  if (!state.selectedHabitId) return;
  clearFeedback();
  await loadHabitDetails(state.selectedHabitId);
});

setSelectedDate(todayIsoDate());
loadHabits();
