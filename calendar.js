// The month calendar, and the switch between Month and List.
// Uses the rules in month.js and the helpers in app.js and home.js.

const MAX_BARS = 2; // with more shifts, a day shows the first one and "+2"

// The month and day on the screen. They stay while a form is open on top, so
// the user comes back to the same day. day is null until a day is tapped.
let calendar = { month: todayText().slice(0, 7), day: todayText() };
let calendarToday = todayText();

const isMonthOpen = () => topScreen() === "shifts-screen" && !byId("month-view").hidden;

function showView(view) {
  byId("month-view").hidden = view !== "month";
  byId("list-view").hidden = view !== "list";
  byId("show-month").setAttribute("aria-pressed", view === "month");
  byId("show-list").setAttribute("aria-pressed", view === "list");
}

for (const view of ["month", "list"]) {
  byId(`show-${view}`).addEventListener("click", () => {
    showView(view);
    window.scrollTo(0, 0);
  });
}

for (const [id, step] of [["previous-month", -1], ["next-month", 1]]) {
  byId(id).addEventListener("click", () => {
    const month = moveMonth(calendar.month, step);
    const today = todayText();
    calendar = { month, day: today.slice(0, 7) === month ? today : null };
    clearNotes();
    renderMonth();
  });
}

function renderMonth() {
  // On a new day, the chosen day goes on if it was today.
  const today = todayText();
  if (calendarToday !== today && calendar.day === calendarToday) {
    calendar = { month: today.slice(0, 7), day: today };
  }
  calendarToday = today;
  const { month } = calendar;
  const shifts = shiftsInMonth(month, data.shifts);
  const total = addUp(shifts);
  byId("month-title").textContent = formatMonth(month);
  byId("month-total").textContent = shifts.length === 0
    ? "No shifts this month"
    : `${countShifts(shifts.length)}, ${formatHours(total.minutes)}, ${shortMoney(total.cents)}`;
  byId("month-total-note").hidden = shifts.length === 0;
  byId("month-total-note").textContent =
    `Estimated pay before tax${total.includesPlanned ? ", includes planned shifts" : ""}` +
    (total.includesOverlap ? ", includes overlapping shifts" : "");

  byId("month-days").replaceChildren(...monthDays(month, data.shifts).map(dayCell));
  // Tab stops once in the grid. The arrow keys move from day to day.
  const cells = [...byId("month-days").querySelectorAll("button")];
  const entry = cells.find(({ dataset }) => dataset.date === calendar.day) ?? cells[0];
  for (const cell of cells) cell.tabIndex = cell === entry ? 0 : -1;

  const ids = [...new Set([...shifts].sort(byStart).map(({ workplaceId }) => workplaceId))];
  byId("month-places").replaceChildren(...ids.map((id) => nameWithColour(findWorkplace(id), "li")));
  renderDay();
}

function dayCell({ date, isInMonth, shifts }) {
  const number = String(Number(date.slice(8)));
  if (!isInMonth) {
    const other = element("span", number, "day-cell other-month");
    other.setAttribute("aria-hidden", "true");
    return other;
  }
  const today = todayText();
  const isPast = date < today;
  const cell = element("button", "", "day-cell");
  cell.type = "button";
  cell.dataset.date = date;
  cell.classList.toggle("past", isPast);
  cell.classList.toggle("empty", shifts.length === 0);
  cell.setAttribute("aria-pressed", date === calendar.day);
  cell.setAttribute("aria-label", dayLabel(date, shifts));
  if (date === today) cell.setAttribute("aria-current", "date");

  cell.append(element("span", number, "cell-number"));
  const shown = shifts.length > MAX_BARS ? shifts.slice(0, 1) : shifts;
  for (const shift of shown) {
    const bar = element("span", shift.rosteredStart, "bar");
    bar.style.setProperty("--place", colourHex(findWorkplace(shift.workplaceId)));
    cell.append(bar);
  }
  if (shifts.length > shown.length) cell.append(element("span", `+${shifts.length - shown.length}`, "more"));
  if (shifts.length === 0 && !isPast) cell.append(element("span", "+", "plus"));
  cell.addEventListener("click", () => {
    clearNotes();
    selectDay(date);
  });
  return cell;
}

// The whole day in one sentence, for screen readers.
function dayLabel(date, shifts) {
  const texts = shifts.map((shift) =>
    `${placeName(shift)} ${formatTimes(shift.rosteredStart, shift.rosteredEnd)}`);
  return [
    formatDay(date, { weekday: "long", day: "numeric", month: "long" }),
    texts.length > 0 ? `${countShifts(texts.length)}: ${texts.join(", ")}` : "no shifts",
    ...(hasOverlap(shifts) ? [dayNote(shifts)] : []),
    ...notesFromDayBefore(date, data.shifts),
    ...overlapNotes(date, data.shifts),
  ].join(", ");
}

function selectDay(date) {
  calendar.day = date;
  renderMonth();
  focusDay();
  byId("day-detail").scrollIntoView({ block: "nearest" });
}

// Opens the Calendar tab on this day, for example from a card on home.
function openDay(date) {
  calendar = { month: date.slice(0, 7), day: date };
  showView("month");
  renderMonth();
  openTab("shifts-screen");
  focusDay();
  byId("day-detail").scrollIntoView({ block: "nearest" });
}

function focusDay() {
  byId("month-days").querySelector('[tabindex="0"]').focus({ preventScroll: true });
}

const KEY_STEPS = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

byId("month-days").addEventListener("keydown", (event) => {
  const step = KEY_STEPS[event.key];
  const from = event.target.closest("[data-date]");
  if (!step || !from) return;
  event.preventDefault(); // do not scroll
  const to = byId("month-days").querySelector(`[data-date="${addDays(from.dataset.date, step)}"]`);
  if (!to) return; // the end of the month
  from.tabIndex = -1;
  to.tabIndex = 0;
  to.focus();
});

// ---------- The day below the grid ----------

const shortDay = (date) => formatDay(date, { weekday: "short", day: "numeric" }).replace(",", "");

function renderDay() {
  const { day } = calendar;
  byId("day-picked").hidden = !day;
  byId("day-hint").hidden = Boolean(day);
  if (!day) return;
  const shifts = data.shifts.filter(({ date }) => date === day).sort(byStart);
  byId("day-title").textContent = `${shortDay(day)} ${formatDay(day, { month: "long" })}`;
  byId("day-note").textContent = dayNote(shifts);
  byId("day-before").replaceChildren(
    ...[...notesFromDayBefore(day, data.shifts), ...overlapNotes(day, data.shifts)].map((text) => element("p", text)));
  byId("day-shifts").replaceChildren(...shifts.map(dayRow));
  byId("add-on-day").textContent = `Add a shift on ${shortDay(day)}`;
}

function dayRow(shift) {
  const row = shiftButton(shift, "later-row");
  row.append(element("span", "", "side-bar"), ...shiftDetails(shift));
  return row;
}

byId("add-on-day").addEventListener("click", () => {
  const { day } = calendar;
  if (data.workplaces.length > 0) openShiftForm(null, openScreen, "", day);
  else openWorkplaceForm(null, (id) => openShiftForm(null, replaceScreen, id, day));
});
