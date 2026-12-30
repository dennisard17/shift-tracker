// The page: saving data, showing lists and handling buttons.
// User input is always shown with textContent, never as HTML.

const STORAGE_KEY = "shift-tracker";
const BACKUP_KEY = "shift-tracker-backup-v1"; // old data, never changed again
const byId = (id) => document.getElementById(id);

// ---------- Saved data ----------

const emptyData = () => ({ version: DATA_VERSION, workplaces: [], shifts: [] });
let data = emptyData();
let canSave = true;

function loadData() {
  let text;
  let saved;
  try {
    text = localStorage.getItem(STORAGE_KEY);
    saved = text === null ? emptyData() : JSON.parse(text);
    if (!isReadable(saved)) throw new Error("Unexpected data");
  } catch {
    // Stop saving, so data we cannot read is never overwritten.
    canSave = false;
    showStorageError("Your saved data could not be read, so changes cannot be saved.");
    return;
  }

  data = migrateData(saved);
  if (saved.version === DATA_VERSION) return;
  try {
    // Backup first. If it fails, the old data stays as it is.
    if (localStorage.getItem(BACKUP_KEY) === null) localStorage.setItem(BACKUP_KEY, text);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    canSave = false;
    showStorageError("Your data could not be updated, so changes cannot be saved. Nothing was lost.");
  }
}

// Saves first and only then updates the page. Returns false if saving failed.
function saveData(newData) {
  if (!canSave) return false;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(newData));
  } catch {
    showStorageError("Your change was not saved. This browser is blocking storage or it is full.");
    return false;
  }
  data = newData;
  byId("storage-error").hidden = true;
  render();
  return true;
}

function showStorageError(message) {
  byId("storage-error").textContent = message;
  byId("storage-error").hidden = false;
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2);
const findWorkplace = (id) => data.workplaces.find((workplace) => workplace.id === id);
const findShift = (id) => data.shifts.find((shift) => shift.id === id);

// Adds the item, or replaces the one with the same id.
function addOrReplace(list, item) {
  return list.some((old) => old.id === item.id)
    ? list.map((old) => (old.id === item.id ? item : old))
    : [...list, item];
}

// ---------- Showing the lists ----------

// Creates an element. Text goes in as plain text.
function element(tag, text = "", className = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function actionButton(text, label, onClick) {
  const button = element("button", text);
  button.type = "button";
  button.setAttribute("aria-label", `${text} ${label}`);
  button.addEventListener("click", onClick);
  return button;
}

function actions(label, onEdit, onDelete) {
  const box = element("div", "", "buttons");
  box.append(actionButton("Edit", label, onEdit), actionButton("Delete", label, onDelete));
  return box;
}

const DAY_NAMES = { weekday: "Weekday", saturday: "Saturday", sunday: "Sunday" };
const formatRate = (rate) => formatMoney(rate, 4);

function formatDate(date) {
  return new Date(`${date}T12:00`).toLocaleDateString("en-GB", {
    weekday: "short", day: "numeric", month: "short", year: "numeric",
  });
}

function formatTimes(start, end) {
  return `${start}-${end}${endsNextDay(start, end) ? " (ends next day)" : ""}`;
}

function render() {
  renderTotal();
  renderShifts();
  renderWorkplaces();
}

function renderTotal() {
  const total = addUp(data.shifts);
  byId("total").hidden = data.shifts.length === 0;
  byId("total-pay").textContent = formatMoney(total.cents / 100);
  byId("total-hours").textContent =
    `All shifts: ${formatHours(total.minutes)}` +
    (total.includesPlanned ? ", includes planned shifts" : "");
}

function renderShifts() {
  const list = byId("shift-list");
  list.replaceChildren();
  if (data.shifts.length === 0) {
    const text = data.workplaces.length === 0
      ? "Add a workplace first, then add your shifts."
      : "No shifts yet.";
    list.append(element("p", text, "hint"));
    return;
  }

  const sorted = [...data.shifts].sort((a, b) =>
    `${a.date} ${a.rosteredStart}`.localeCompare(`${b.date} ${b.rosteredStart}`)
  );
  let lastDate = "";
  for (const shift of sorted) {
    if (shift.date !== lastDate) list.append(element("h3", formatDate(shift.date)));
    lastDate = shift.date;
    list.append(shiftCard(shift));
  }
}

function shiftCard(shift) {
  const name = findWorkplace(shift.workplaceId)?.name ?? "Unknown workplace";
  const card = element("article", "", "card");
  const head = element("div", "", "card-head");
  head.append(element("strong", name), element("strong", formatHours(countedMinutes(shift)), "hours"));
  card.append(
    head,
    element("p", `Time: ${formatTimes(shift.rosteredStart, shift.rosteredEnd)}`),
    element("p", `Unpaid break: ${shift.breakMinutes} min`),
    element("p", `${DAY_NAMES[dayType(shift.date)]} rate: ${formatRate(shift.rate)} per hour`),
    element("p", `Estimated pay before tax: ${formatMoney(payCents(shift) / 100)}`),
    actions(`shift at ${name} on ${formatDate(shift.date)}`,
      () => openShiftForm(shift.id), () => deleteShift(shift.id))
  );
  return card;
}

function renderWorkplaces() {
  const list = byId("workplace-list");
  list.replaceChildren();
  if (data.workplaces.length === 0) {
    list.append(element("p", "No workplaces yet.", "hint"));
    return;
  }
  const sorted = [...data.workplaces].sort((a, b) => a.name.localeCompare(b.name));
  for (const workplace of sorted) {
    const card = element("article", "", "card");
    card.append(element("strong", workplace.name));
    for (const type of DAY_TYPES) {
      const note = workplace[`${type}Rate`] === null ? " (same as weekday)" : "";
      card.append(element("p", `${DAY_NAMES[type]}: ${formatRate(rateFor(workplace, type))} per hour${note}`));
    }
    card.append(
      actions(workplace.name,
        () => openWorkplaceForm(workplace.id), () => deleteWorkplace(workplace.id))
    );
    list.append(card);
  }
}

// ---------- Questions ----------

// Shows a question and waits for the answer: true for yes, false for no.
// Without a "no" text it is a simple message with one button.
// With showRateChoice it also shows which shifts should get a new rate.
function ask({ title, text, yes, no, showRateChoice = false }) {
  const dialog = byId("ask-dialog");
  byId("ask-title").textContent = title;
  byId("ask-text").textContent = text;
  byId("ask-yes").textContent = yes;
  byId("ask-no").textContent = no ?? "";
  byId("ask-no").hidden = !no;
  byId("rate-choice").hidden = !showRateChoice;
  byId("rate-later").checked = true;
  dialog.showModal();
  return new Promise((resolve) => {
    // Answer right away on the click. The dialog's own "close" event can come
    // late and mix up the answers of two questions.
    const answer = (value) => {
      dialog.close();
      resolve(value);
    };
    byId("ask-yes").onclick = () => answer(true);
    byId("ask-no").onclick = () => answer(false);
    dialog.oncancel = (event) => { // Esc key or phone back button
      event.preventDefault();
      answer(false);
    };
  });
}

// ---------- Forms ----------

let editingId = null; // null means we are adding something new

// Reads a field. The browser gives "" for half-typed input such as "12/--/2027",
// so we return "invalid" to show an error instead of ignoring it.
function readField(field) {
  return field.validity.badInput ? "invalid" : field.value.trim();
}

function showErrors(form, errors) {
  const list = form.querySelector("ul.error");
  list.replaceChildren(...errors.map((error) => element("li", error.message)));
  list.hidden = errors.length === 0;
  for (const field of form.elements) field.removeAttribute("aria-invalid");
  // A time has two dropdowns. Its error is shown on the hour.
  const findField = ({ field }) => form.elements[field] ?? form.elements[`${field}Hour`];
  for (const error of errors) findField(error).setAttribute("aria-invalid", "true");
  if (errors.length > 0) findField(errors[0]).focus();
}

function saveFromForm(form, newData) {
  if (saveData(newData)) {
    form.closest("dialog").close();
    return;
  }
  const list = form.querySelector("ul.error");
  list.replaceChildren(element("li", byId("storage-error").textContent));
  list.hidden = false;
}

for (const button of document.querySelectorAll("[data-close]")) {
  button.addEventListener("click", () => button.closest("dialog").close());
}

// ---------- Workplaces ----------

function openWorkplaceForm(id = null) {
  const form = byId("workplace-form");
  const workplace = findWorkplace(id);
  editingId = id;
  form.reset();
  showErrors(form, []);
  byId("workplace-dialog-title").textContent = workplace ? "Edit workplace" : "Add workplace";
  if (workplace) {
    form.elements.name.value = workplace.name;
    // An empty rate is null, and null shows as an empty field.
    for (const type of DAY_TYPES) form.elements[`${type}Rate`].value = workplace[`${type}Rate`];
  }
  byId("workplace-dialog").showModal();
}

byId("add-workplace").addEventListener("click", () => openWorkplaceForm());

byId("workplace-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const input = { name: readField(form.elements.name) };
  for (const type of DAY_TYPES) input[`${type}Rate`] = readField(form.elements[`${type}Rate`]);
  const errors = checkWorkplace(input, data.workplaces, editingId);
  showErrors(form, errors);
  if (errors.length > 0) return;

  const old = findWorkplace(editingId);
  const workplace = { id: editingId ?? newId(), name: input.name };
  for (const type of DAY_TYPES) {
    const rate = input[`${type}Rate`];
    workplace[`${type}Rate`] = rate ? Number(rate) : null;
  }

  let shifts = data.shifts;
  const changes = old ? findRateChanges(old, workplace) : [];
  if (changes.length > 0) {
    const lines = changes.map(({ type, from, to }) =>
      `${DAY_NAMES[type]}: ${formatRate(from)} to ${formatRate(to)}`
    );
    const confirmed = await ask({
      title: "Which shifts get the new rate?",
      text: lines.join("\n"),
      yes: "Change rate",
      no: "Go back",
      showRateChoice: true,
    });
    if (!confirmed) return;
    const includePast = byId("rate-all").checked;
    shifts = applyRateChanges(shifts, workplace.id, changes, includePast, todayText());
  }
  saveFromForm(form, {
    ...data,
    workplaces: addOrReplace(data.workplaces, workplace),
    shifts,
  });
});

async function deleteWorkplace(id) {
  const { name } = findWorkplace(id);
  const count = data.shifts.filter((shift) => shift.workplaceId === id).length;
  if (count > 0) {
    await ask({
      title: "This workplace cannot be deleted",
      text: `${name} still has ${count} ${count === 1 ? "shift" : "shifts"}. ` +
        "Delete those shifts or move them to another workplace first.",
      yes: "OK",
    });
    return;
  }
  const confirmed = await ask({
    title: "Delete this workplace?",
    text: `${name} will be deleted. This cannot be undone.`,
    yes: "Delete",
    no: "Keep",
  });
  if (confirmed) {
    saveData({ ...data, workplaces: data.workplaces.filter((workplace) => workplace.id !== id) });
  }
}

// ---------- Shifts ----------

const SHIFT_FIELDS = ["workplaceId", "date", "breakMinutes"];
const TIME_FIELDS = ["rosteredStart", "rosteredEnd"];

// Fills the hour and minute dropdowns. Without a time, the hour is empty and
// the minute is 00.
function fillTime(form, field, time = "") {
  const [hour = "", minute = "00"] = time ? time.split(":") : [];
  const hours = HOURS.map((h) => new Option(hourLabel(h), String(h).padStart(2, "0")));
  const minutes = minuteChoices(minute).map((m) => new Option(m, m));
  form.elements[`${field}Hour`].replaceChildren(new Option("Choose", ""), ...hours);
  form.elements[`${field}Minute`].replaceChildren(...minutes);
  form.elements[`${field}Hour`].value = hour;
  form.elements[`${field}Minute`].value = minute;
}

// "17" and "30" -> "17:30". Returns "" if no hour is chosen.
function readTime(form, field) {
  const hour = form.elements[`${field}Hour`].value;
  return hour && `${hour}:${form.elements[`${field}Minute`].value}`;
}

function openShiftForm(id = null) {
  if (data.workplaces.length === 0) {
    ask({ title: "Add a workplace first", text: "Every shift needs a workplace.", yes: "OK" });
    return;
  }
  const form = byId("shift-form");
  const shift = findShift(id);
  editingId = id;
  form.reset();
  showErrors(form, []);
  byId("shift-dialog-title").textContent = shift ? "Edit shift" : "Add shift";

  const options = data.workplaces.map((workplace) => new Option(workplace.name, workplace.id));
  form.elements.workplaceId.replaceChildren(new Option("Choose a workplace", ""), ...options);
  if (data.workplaces.length === 1) form.elements.workplaceId.value = data.workplaces[0].id;
  if (shift) {
    for (const field of SHIFT_FIELDS) form.elements[field].value = shift[field];
  }
  for (const field of TIME_FIELDS) fillTime(form, field, shift?.[field]);
  byId("shift-dialog").showModal();
}

byId("add-shift").addEventListener("click", () => openShiftForm());

byId("shift-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const input = {};
  for (const field of SHIFT_FIELDS) input[field] = readField(form.elements[field]);
  for (const field of TIME_FIELDS) input[field] = readTime(form, field);
  const errors = checkShift(input, data.workplaces);
  showErrors(form, errors);
  if (errors.length > 0) return;

  const old = findShift(editingId);
  // Start from the old shift, so saved data we do not show (old actual times) is kept.
  const shift = {
    ...old, ...input, id: editingId ?? newId(), breakMinutes: Number(input.breakMinutes),
  };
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
  shift.rate = rateForShift(shift, old, findWorkplace(shift.workplaceId), todayText());
  saveFromForm(form, { ...data, shifts: addOrReplace(data.shifts, shift) });
});

async function deleteShift(id) {
  const shift = findShift(id);
  const confirmed = await ask({
    title: "Delete this shift?",
    text: `${findWorkplace(shift.workplaceId)?.name ?? "Unknown workplace"}, ` +
      `${formatDate(shift.date)}, ${formatTimes(shift.rosteredStart, shift.rosteredEnd)}. ` +
      "This cannot be undone.",
    yes: "Delete",
    no: "Keep",
  });
  if (confirmed) {
    saveData({ ...data, shifts: data.shifts.filter((other) => other.id !== id) });
  }
}

// ---------- Start ----------

// If the app is open in two tabs, reload this one when the other tab saves.
// Reloading also closes open forms, so an old form cannot undo the change.
window.addEventListener("storage", (event) => {
  if (event.key === STORAGE_KEY || event.key === null) location.reload();
});

// A planned shift may have finished while the page was in the background.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) render();
});

loadData();
render();
