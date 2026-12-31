// The "Type a shift" screen. Editing a shift uses the same screen.
// Uses the buttons and the time picker in controls.js.

const shiftForm = byId("shift-form");
const QUICK_BREAKS = ["0", "15", "30", "60"];

const startPicker = timePicker("Start", "rosteredStart");
const endPicker = timePicker("Finish", "rosteredEnd", startPicker.select);
byId("shift-times").append(startPicker.node, endPicker.node);

// open is openScreen or replaceScreen, see screens.js.
function openShiftForm(id = null, open = openScreen, workplaceId = "", date = "") {
  const shift = findShift(id);
  editingId = id;
  shiftForm.reset(); // also clears old error messages
  byId("shift-title").textContent = shift ? "Edit shift" : "Type a shift";
  byId("delete-shift").hidden = !shift;

  fillWorkplaces(shiftForm, shift?.workplaceId ?? workplaceId);
  const nextDays = Array.from({ length: 7 }, (_, i) => addDays(todayText(), i));
  fillChoices(byId("shift-days"), "day", nextDays.map((date) => ({
    value: date,
    content: [
      element("span", formatDay(date, { weekday: "long", month: "long" }), "only-read"),
      element("span", formatDay(date, { weekday: "short" })),
      element("span", String(Number(date.slice(8))), "day-number"),
    ],
  })));
  fillChoices(byId("shift-breaks"), "breakChoice", [
    ...QUICK_BREAKS.map((minutes) => ({ value: minutes, content: minutes === "0" ? "None" : minutes })),
    { value: "other", content: "Other" },
  ]);

  showDate(shift?.date ?? date);
  startPicker.fill(shift?.rosteredStart ?? "");
  endPicker.fill(shift?.rosteredEnd ?? "");
  showBreak(String(shift?.breakMinutes ?? 0));
  overlapIds = "";
  byId("shift-overlap").hidden = true;
  shiftForm.elements.overlapAction.replaceChildren(new Option("Choose", ""));
  showShiftPay();
  openForm(shiftForm, open);
}

// ---------- Day and break: buttons with a field for other values ----------

// The field always has the real value. It is hidden while a button shows it.
function showDate(date) {
  shiftForm.elements.date.value = date;
  setChoice(shiftForm, "day", date);
  showOtherDate(date !== "" && !readChoice(shiftForm, "day"));
}

function showOtherDate(isOpen) {
  byId("other-date-field").hidden = !isOpen;
  byId("other-date").setAttribute("aria-expanded", isOpen);
}

function showBreak(minutes) {
  shiftForm.elements.breakMinutes.value = minutes;
  const isQuick = QUICK_BREAKS.includes(minutes);
  setChoice(shiftForm, "breakChoice", isQuick ? minutes : "other");
  byId("other-break-field").hidden = isQuick;
}

byId("shift-days").addEventListener("input", (event) => showDate(event.target.value));
byId("other-date").addEventListener("click", () => {
  showOtherDate(true);
  shiftForm.elements.date.focus();
});
shiftForm.elements.date.addEventListener("input", () => {
  setChoice(shiftForm, "day", readField(shiftForm.elements.date));
});

byId("shift-breaks").addEventListener("input", (event) => {
  if (event.target.value !== "other") {
    showBreak(event.target.value);
    return;
  }
  byId("other-break-field").hidden = false; // the minutes stay until the user types
});

// ---------- Reading, checking and saving ----------

function readShiftForm() {
  const { elements } = shiftForm;
  return {
    workplaceId: readChoice(shiftForm, "workplaceId"),
    date: readField(elements.date),
    breakMinutes: readField(elements.breakMinutes),
    rosteredStart: startPicker.select.value,
    rosteredEnd: endPicker.select.value,
  };
}

// The shift as it would be saved. Starts from the old shift, so saved data we do
// not show (old actual times) is kept.
// A new shift takes the place of the one it replaces.
function shiftFromForm(replaced) {
  const input = readShiftForm();
  const old = findShift(editingId) ?? replaced;
  const shift = {
    ...old, ...input, id: old?.id ?? newId(), breakMinutes: Number(input.breakMinutes),
  };
  shift.rate = rateForShift(shift, old, findWorkplace(shift.workplaceId), todayText());
  return shift;
}

const shiftErrors = () => checkShift(readShiftForm(), data.workplaces);

// ---------- Shifts at the same time ----------

let overlapIds = ""; // the shifts in the list of choices

// True if the same shift is saved already. An old twin may still be edited.
function isTwin(shift) {
  const old = findShift(editingId);
  if (old && samePlace(old, shift) && sameTimes(old, shift)) return false;
  return Boolean(findTwin(shift, data.shifts));
}

// At the same workplace the user chooses: replace the other shift or keep both.
function showOverlapChoice(shift) {
  const others = !shift || isTwin(shift) ? [] : newOverlaps(data.shifts, addOrReplace(data.shifts, shift))
    .filter(({ first, second }) => samePlace(first, second))
    .map(({ first, second }) => (first.id === shift.id ? second : first));
  byId("shift-overlap").hidden = others.length === 0;
  const ids = others.map(({ id }) => id).join();
  if (ids === overlapIds) return;
  overlapIds = ids;
  shiftForm.elements.overlapAction.replaceChildren(
    new Option("Choose", ""),
    ...others.map((other) => new Option(`Replace ${timesWithDay(other, shift.date)}`, other.id)),
    new Option(others.length > 1 ? "Keep all" : "Keep both", "add")
  );
}

// What would be saved: { shift, shifts }
function formResult() {
  const action = shiftForm.elements.overlapAction.value;
  const shift = shiftFromForm(findShift(action));
  const others = data.shifts.filter(({ id }) => id !== action || id === shift.id);
  return { shift, shifts: addOrReplace(others, shift) };
}

function formErrors() {
  const errors = shiftErrors();
  if (errors.length > 0) return errors;
  if (isTwin(shiftFromForm())) return [{ field: "rosteredStart", message: "You already have this shift." }];
  if (!byId("shift-overlap").hidden && !shiftForm.elements.overlapAction.value) {
    return [{ field: "overlapAction", message: "Choose if this shift replaces the other one." }];
  }
  return [];
}

function showShiftPay() {
  const isValid = shiftErrors().length === 0;
  showOverlapChoice(isValid ? shiftFromForm() : null);
  const { shift, shifts } = isValid ? formResult() : { shift: null, shifts: data.shifts };
  byId("shift-hours").textContent = shift ? formatHours(countedMinutes(shift)) : "";
  byId("shift-pay").textContent = shift ? formatMoney(payCents(shift) / 100) : "\u2013";
  // The list of choices above already asks about the same workplace.
  const isAsked = ({ first, second }) =>
    samePlace(first, second) && ["", "add"].includes(shiftForm.elements.overlapAction.value);
  const hasWarning = showSaveWarning("shift-warning", shifts, isAsked);
  byId("shift-save").textContent = hasWarning ? "Save anyway" : "Save shift";
}
shiftForm.addEventListener("input", showShiftPay);

const shiftFormIsFine = setUpErrors(shiftForm, formErrors);

shiftForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!shiftFormIsFine()) return;
  const { shift, shifts } = formResult();
  if (isLongShift(shift)) {
    const length = shiftLength(shift.rosteredStart, shift.rosteredEnd);
    const confirmed = await ask({
      title: `This shift is ${formatHours(length)}. Is that right?`,
      text: `${formatTimes(shift.rosteredStart, shift.rosteredEnd)}, before any break.`,
      yes: "Yes, save",
      no: "Go back",
    });
    if (!confirmed) return;
  }
  if (saveFromForm(shiftForm, { ...data, shifts }, leaveShiftForm)) {
    if (!showGroup(`shift-${shift.id}`) && isMonthOpen()) focusDay();
    tellSaved("Shift saved.", [shift]);
  }
});

byId("delete-shift").addEventListener("click", () => deleteShift(editingId));

async function deleteShift(id) {
  const shift = findShift(id);
  const confirmed = await ask({
    title: "Delete this shift?",
    text: `${placeName(shift)}, ` +
      `${formatDate(shift.date)}, ${formatTimes(shift.rosteredStart, shift.rosteredEnd)}. ` +
      "This cannot be undone.",
    yes: "Delete",
    no: "Keep",
  });
  if (!confirmed) return;
  // The groups around the shift, from inside to outside. If this was the last
  // shift of the week, the week is gone too, so the focus goes to the month.
  const groups = [...document.querySelectorAll("#shift-list .group")]
    .filter((group) => group.querySelector(`[data-key="shift-${id}"]`))
    .map((group) => group.dataset.key)
    .reverse();
  if (saveData({ ...data, shifts: data.shifts.filter((other) => other.id !== id) })) {
    leaveForms(); // if it was deleted in the form
    tellSaved("Shift deleted.");
    if (isMonthOpen()) focusDay();
    else if (topScreen() === "shifts-screen" && !groups.some(showGroup)) {
      document.querySelector("#shift-list summary").focus();
    }
  }
}

