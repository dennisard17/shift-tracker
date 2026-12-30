// The page: saving data, showing lists and handling buttons.
// User input is always shown with textContent, never as HTML.

const STORAGE_KEY = "shift-tracker";
const byId = (id) => document.getElementById(id);

// ---------- Saved data ----------

let data = { workplaces: [], shifts: [] };
let canSave = true;

function loadData() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved === null) {
      data = { workplaces: [], shifts: [] };
    } else if (Array.isArray(saved.workplaces) && Array.isArray(saved.shifts)) {
      data = saved;
    } else {
      throw new Error("Unexpected data");
    }
    canSave = true;
    byId("storage-error").hidden = true;
  } catch {
    // Stop saving, so data we cannot read is never overwritten.
    canSave = false;
    showStorageError("Your saved data could not be read, so changes cannot be saved.");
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

const formatRate = (rate) =>
  rate.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 4 });

function formatDate(date) {
  return new Date(`${date}T12:00`).toLocaleDateString("en-GB", {
    weekday: "short", day: "numeric", month: "short", year: "numeric",
  });
}

function formatTimes(start, end) {
  return `${start}-${end}${endsNextDay(start, end) ? " (ends next day)" : ""}`;
}

function render() {
  renderShifts();
  renderWorkplaces();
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
  card.append(head, element("p", `Rostered: ${formatTimes(shift.rosteredStart, shift.rosteredEnd)}`));
  if (shift.actualStart) {
    card.append(element("p", `Actual: ${formatTimes(shift.actualStart, shift.actualEnd)}`));
  }
  card.append(
    element("p", `Unpaid break: ${shift.breakMinutes} min`),
    element("p", `Rate: ${formatRate(shift.rate)} per hour`),
    element("p", `Hours use ${timesToCount(shift).type} times.`, "hint"),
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
    card.append(
      element("strong", workplace.name),
      element("p", `Current rate: ${formatRate(workplace.rate)} per hour`),
      actions(workplace.name,
        () => openWorkplaceForm(workplace.id), () => deleteWorkplace(workplace.id))
    );
    list.append(card);
  }
}

// ---------- Questions ----------

// Shows a question and waits for the answer: true for yes, false for no.
// Without a "no" text it is a simple message with one button.
function ask({ title, text, yes, no }) {
  const dialog = byId("ask-dialog");
  byId("ask-title").textContent = title;
  byId("ask-text").textContent = text;
  byId("ask-yes").textContent = yes;
  byId("ask-no").textContent = no ?? "";
  byId("ask-no").hidden = !no;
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

// Reads a field. The browser gives "" for half-typed input such as "17:--",
// so we return "invalid" to show an error instead of ignoring it.
function readField(field) {
  return field.validity.badInput ? "invalid" : field.value.trim();
}

function showErrors(form, errors) {
  const list = form.querySelector("ul.error");
  list.replaceChildren(...errors.map((error) => element("li", error.message)));
  list.hidden = errors.length === 0;
  for (const field of form.elements) field.removeAttribute("aria-invalid");
  for (const error of errors) form.elements[error.field].setAttribute("aria-invalid", "true");
  if (errors.length > 0) form.elements[errors[0].field].focus();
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
  byId("rate-hint").hidden = !workplace;
  if (workplace) {
    form.elements.name.value = workplace.name;
    form.elements.rate.value = workplace.rate;
  }
  byId("workplace-dialog").showModal();
}

byId("add-workplace").addEventListener("click", () => openWorkplaceForm());

byId("workplace-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const input = {
    name: readField(form.elements.name),
    rate: readField(form.elements.rate),
  };
  const errors = checkWorkplace(input, data.workplaces, editingId);
  showErrors(form, errors);
  if (errors.length > 0) return;

  const old = findWorkplace(editingId);
  const workplace = { id: editingId ?? newId(), name: input.name, rate: Number(input.rate) };
  const rateChanged = old && old.rate !== workplace.rate;
  if (rateChanged) {
    const confirmed = await ask({
      title: "Change the hourly rate?",
      text: `From ${formatRate(old.rate)} to ${formatRate(workplace.rate)}. ` +
        "Shifts dated today or later will use the new rate. Past shifts keep the old rate.",
      yes: "Change rate",
      no: "Go back",
    });
    if (!confirmed) return;
  }
  saveFromForm(form, {
    workplaces: addOrReplace(data.workplaces, workplace),
    shifts: rateChanged
      ? applyNewRate(data.shifts, workplace.id, workplace.rate, todayText())
      : data.shifts,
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

const SHIFT_FIELDS = [
  "workplaceId", "date", "rosteredStart", "rosteredEnd",
  "actualStart", "actualEnd", "breakMinutes",
];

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
  byId("shift-dialog").showModal();
}

byId("add-shift").addEventListener("click", () => openShiftForm());

byId("shift-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const input = {};
  for (const field of SHIFT_FIELDS) input[field] = readField(form.elements[field]);
  const errors = checkShift(input, data.workplaces);
  showErrors(form, errors);
  if (errors.length > 0) return;

  const shift = { ...input, id: editingId ?? newId(), breakMinutes: Number(input.breakMinutes) };
  const long = findLongShift(shift);
  if (long) {
    const confirmed = await ask({
      title: `This shift is ${formatHours(long.minutes)}. Is that right?`,
      text: `${formatTimes(long.start, long.end)}, before any break.`,
      yes: "Yes, save",
      no: "Go back",
    });
    if (!confirmed) return;
  }
  shift.rate = rateForShift(
    shift, findShift(editingId), findWorkplace(shift.workplaceId), todayText()
  );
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

loadData();
render();
