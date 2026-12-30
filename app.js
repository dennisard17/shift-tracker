// The page: saving data, showing lists and handling buttons.
// User input is always shown with textContent, never as HTML.

const STORAGE_KEY = "shift-tracker";
// Each old version has its own backup, for example "shift-tracker-backup-v1".
// A backup is never changed again.
const backupKey = (version) => `shift-tracker-backup-v${version}`;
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
    const key = backupKey(versionOf(saved));
    if (localStorage.getItem(key) === null) localStorage.setItem(key, text);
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

const formatDate = (date) =>
  formatDay(date, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const formatShortDate = (date) =>
  formatDay(date, { weekday: "short", day: "numeric", month: "short" });

function formatTimes(start, end) {
  return `${start}-${end}${endsNextDay(start, end) ? " (ends next day)" : ""}`;
}

let shownState = ""; // what the page showed last, see refreshIfOutdated

function render() {
  const groups = groupShifts(data.shifts, todayText());
  renderSummary(groups.thisWeek);
  renderShifts(groups);
  renderWorkplaces();
  shownState = currentState();
}

// Changes when a new day starts or when a planned shift finishes.
function currentState() {
  return `${todayText()} ${data.shifts.filter((shift) => isPlanned(shift)).length}`;
}

function refreshIfOutdated() {
  if (!document.hidden && currentState() !== shownState) render();
}

function renderSummary(thisWeek) {
  const total = addUp(thisWeek.shifts);
  byId("summary-hours").textContent = formatHours(total.minutes);
  byId("summary-pay").textContent = formatMoney(total.cents / 100);
  byId("summary-planned").hidden = !total.includesPlanned;
}

function renderShifts({ thisWeek, upcoming, past }) {
  const list = byId("shift-list");
  // Remember what is open, because the whole list is built again.
  const wasOpen = new Map(
    [...list.querySelectorAll("details")].map((group) => [group.dataset.key, group.open])
  );
  list.replaceChildren(weekGroup("this-week", thisWeek, "This week"));
  if (thisWeek.shifts.length === 0) {
    const text = data.workplaces.length === 0
      ? "Add a workplace first, then add your shifts."
      : "No shifts this week.";
    list.querySelector("details").append(element("p", text, "hint"));
  }

  if (upcoming.length > 0) list.append(element("h3", "Upcoming weeks"));
  for (const week of upcoming) list.append(weekGroup("upcoming", week));

  if (past.length > 0) list.append(element("h3", "Past weeks"));
  for (const { month, weeks } of past) {
    const group = shiftGroup(`month-${month}`, formatMonth(month), weeks.flatMap((week) => week.shifts));
    group.append(...weeks.map((week) => weekGroup("past", week)));
    list.append(group);
  }

  for (const group of list.querySelectorAll("details")) {
    const openAtFirst = /^(this-week|upcoming)/.test(group.dataset.key);
    group.open = wasOpen.get(group.dataset.key) ?? openAtFirst;
  }
}

// <details> opens and closes by itself, also by keyboard and screen reader.
function foldable(key, className, ...summaryParts) {
  const details = element("details", "", className);
  const summary = element("summary");
  details.dataset.key = key;
  summary.append(...summaryParts);
  details.append(summary);
  return details;
}

// A group with its title and totals, which also show when it is closed.
function shiftGroup(key, title, shifts) {
  const total = addUp(shifts);
  const text = `${formatHours(total.minutes)}, ${formatMoney(total.cents / 100)}` +
    (total.includesPlanned ? ", includes planned shifts" : "");
  return foldable(key, "group", element("strong", title), element("span", text, "totals"));
}

function weekGroup(section, week, name = "") {
  const title = (name ? `${name}, ` : "") + formatWeek(week.monday);
  const group = shiftGroup(`${section}-${week.monday}`, title, week.shifts);
  group.append(...week.shifts.map(shiftCard));
  return group;
}

function shiftCard(shift) {
  const name = findWorkplace(shift.workplaceId)?.name ?? "Unknown workplace";
  const { rosteredStart: start, rosteredEnd: end } = shift;
  const top = element("span", "", "row");
  top.append(element("strong", name), element("strong", formatHours(countedMinutes(shift)), "amount"));
  const bottom = element("span", "", "row");
  bottom.append(
    element("span", `${formatShortDate(shift.date)}, ${start}-${end}`),
    element("span", formatMoney(payCents(shift) / 100), "amount")
  );
  const card = foldable(`shift-${shift.id}`, "card shift", top, bottom);
  if (endsNextDay(start, end)) card.append(element("p", "Ends the next day"));
  card.append(
    element("p", `Unpaid break: ${shift.breakMinutes} min`),
    element("p", `${DAY_NAMES[dayType(shift.date)]} rate: ${formatRate(shift.rate)} per hour`),
    actions(`shift at ${name} on ${formatDate(shift.date)}`,
      () => openShiftForm(shift.id), () => deleteShift(shift.id))
  );
  return card;
}

// Opens the groups around a shift or week and moves the focus there.
// Saving builds the list again, so without this the keyboard position is lost.
function showGroup(key) {
  const target = [...document.querySelectorAll("#shift-list details")]
    .find((group) => group.dataset.key === key);
  if (!target) return false;
  for (let group = target.parentElement.closest("details"); group;
    group = group.parentElement.closest("details")) {
    group.open = true;
  }
  target.querySelector("summary").focus();
  return true;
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
    card.dataset.id = workplace.id;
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

// ---------- Messages ----------

// Shows a short message at the bottom of the page until the user closes it.
function showMessage(text) {
  byId("message").hidden = text === "";
  byId("message-text").textContent = text;
}
byId("message-close").addEventListener("click", () => showMessage(""));

// ---------- Forms ----------

let editingId = null; // null means we are adding something new

// Reads a field. The browser gives "" for half-typed input such as "12/--/2027",
// so we return "invalid" to show an error instead of ignoring it.
function readField(field) {
  return field.validity.badInput ? "invalid" : field.value.trim();
}

// A time has two dropdowns. Its error is shown on the hour.
function findField(form, name) {
  return form.elements[name] ?? form.elements[`${name}Hour`];
}

function showErrors(form, errors) {
  const list = form.querySelector("ul.error");
  list.replaceChildren(...errors.map((error) => element("li", error.message)));
  list.hidden = errors.length === 0;
  for (const field of form.elements) field.removeAttribute("aria-invalid");
  for (const error of errors) findField(form, error.field).setAttribute("aria-invalid", "true");
}

// Checks the form on Save. After that, each error disappears as soon as its
// field is fixed. New errors wait for the next Save, so typing is not disturbed.
// Returns a function that checks the form and tells if it is fine.
function setUpErrors(form, findErrors) {
  let shown = [];
  const show = (errors) => {
    shown = errors;
    showErrors(form, errors);
  };
  form.addEventListener("reset", () => show([]));
  form.addEventListener("input", () => {
    if (shown.length === 0) return;
    const fields = shown.map((error) => error.field);
    const left = findErrors().filter((error) => fields.includes(error.field));
    // Only update on a change, so screen readers do not repeat the messages.
    if (JSON.stringify(left) !== JSON.stringify(shown)) show(left);
  });
  return () => {
    show(findErrors());
    if (shown.length > 0) findField(form, shown[0].field).focus();
    return shown.length === 0;
  };
}

// Returns true if the data was saved.
function saveFromForm(form, newData) {
  if (saveData(newData)) {
    form.closest("dialog").close();
    return true;
  }
  const list = form.querySelector("ul.error");
  list.replaceChildren(element("li", byId("storage-error").textContent));
  list.hidden = false;
  return false;
}

for (const button of document.querySelectorAll("[data-close]")) {
  button.addEventListener("click", () => button.closest("dialog").close());
}

// ---------- Workplaces ----------

function openWorkplaceForm(id = null) {
  const form = byId("workplace-form");
  const workplace = findWorkplace(id);
  editingId = id;
  form.reset(); // also clears old error messages
  byId("workplace-dialog-title").textContent = workplace ? "Edit workplace" : "Add workplace";
  if (workplace) {
    form.elements.name.value = workplace.name;
    // An empty rate is null, and null shows as an empty field.
    for (const type of DAY_TYPES) form.elements[`${type}Rate`].value = workplace[`${type}Rate`];
    form.elements.usualBreak.value = workplace.usualBreak;
    form.elements.usualTime.value = workplace.usualTime ?? "";
  }
  byId("workplace-dialog").showModal();
}

byId("add-workplace").addEventListener("click", () => openWorkplaceForm());

function readWorkplaceForm() {
  const { elements } = byId("workplace-form");
  const input = { name: readField(elements.name) };
  for (const type of DAY_TYPES) input[`${type}Rate`] = readField(elements[`${type}Rate`]);
  input.usualBreak = readField(elements.usualBreak);
  input.usualTime = elements.usualTime.value;
  return input;
}

const workplaceFormIsFine = setUpErrors(byId("workplace-form"), () =>
  checkWorkplace(readWorkplaceForm(), data.workplaces, editingId)
);

byId("workplace-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  if (!workplaceFormIsFine()) return;

  const input = readWorkplaceForm();
  const old = findWorkplace(editingId);
  const workplace = { id: editingId ?? newId(), name: input.name };
  for (const type of DAY_TYPES) {
    const rate = input[`${type}Rate`];
    workplace[`${type}Rate`] = rate ? Number(rate) : null;
  }
  workplace.usualBreak = input.usualBreak ? Number(input.usualBreak) : null;
  workplace.usualTime = input.usualTime || null;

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
  const saved = saveFromForm(form, {
    ...data,
    workplaces: addOrReplace(data.workplaces, workplace),
    shifts,
  });
  if (saved) focusWorkplace(workplace.id);
});

// Moves the focus to the workplace's Edit button, or to "Add workplace".
function focusWorkplace(id) {
  const card = [...byId("workplace-list").children].find((node) => node.dataset.id === id);
  (card?.querySelector("button") ?? byId("add-workplace")).focus();
}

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
  if (!confirmed) return;
  const workplaces = data.workplaces.filter((workplace) => workplace.id !== id);
  if (saveData({ ...data, workplaces })) focusWorkplace(id);
}

// ---------- Shifts ----------

const SHIFT_FIELDS = ["workplaceId", "date", "breakMinutes"];
const TIME_FIELDS = ["rosteredStart", "rosteredEnd"];

// Fills an hour and a minute dropdown. Without a time, the hour is empty and
// the minute is 00.
function fillTime(hourSelect, minuteSelect, time) {
  const [hour = "", minute = "00"] = time ? time.split(":") : [];
  const hours = HOURS.map((h) => new Option(hourLabel(h), String(h).padStart(2, "0")));
  const minutes = minuteChoices(minute).map((m) => new Option(m, m));
  hourSelect.replaceChildren(new Option("Choose", ""), ...hours);
  minuteSelect.replaceChildren(...minutes);
  hourSelect.value = hour;
  minuteSelect.value = minute;
}

// "17" and "30" -> "17:30". Returns "" if no hour is chosen.
function readTime(hourSelect, minuteSelect) {
  return hourSelect.value && `${hourSelect.value}:${minuteSelect.value}`;
}

const timeSelects = (form, field) =>
  [form.elements[`${field}Hour`], form.elements[`${field}Minute`]];

function fillWorkplaces(select) {
  const options = data.workplaces.map((workplace) => new Option(workplace.name, workplace.id));
  select.replaceChildren(new Option("Choose a workplace", ""), ...options);
  if (data.workplaces.length === 1) select.value = data.workplaces[0].id;
}

// Returns true if there is a workplace. If not, it tells the user to add one.
function hasWorkplace() {
  if (data.workplaces.length > 0) return true;
  ask({ title: "Add a workplace first", text: "Every shift needs a workplace.", yes: "OK" });
  return false;
}

function openShiftForm(id = null) {
  if (!hasWorkplace()) return;
  const form = byId("shift-form");
  const shift = findShift(id);
  editingId = id;
  form.reset(); // also clears old error messages
  byId("shift-dialog-title").textContent = shift ? "Edit shift" : "Add shift";

  fillWorkplaces(form.elements.workplaceId);
  if (shift) {
    for (const field of SHIFT_FIELDS) form.elements[field].value = shift[field];
  }
  for (const field of TIME_FIELDS) fillTime(...timeSelects(form, field), shift?.[field]);
  byId("shift-dialog").showModal();
}

byId("add-shift").addEventListener("click", () => openShiftForm());

function readShiftForm() {
  const form = byId("shift-form");
  const input = {};
  for (const field of SHIFT_FIELDS) input[field] = readField(form.elements[field]);
  for (const field of TIME_FIELDS) input[field] = readTime(...timeSelects(form, field));
  return input;
}

const shiftFormIsFine = setUpErrors(byId("shift-form"), () =>
  checkShift(readShiftForm(), data.workplaces)
);

byId("shift-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  if (!shiftFormIsFine()) return;

  const input = readShiftForm();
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
  if (saveFromForm(form, { ...data, shifts: addOrReplace(data.shifts, shift) })) {
    showGroup(`shift-${shift.id}`);
  }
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
  if (!confirmed) return;
  // The groups around the shift, from inside to outside. If this was the last
  // shift of the week, the week is gone too, so the focus goes to the month.
  const groups = [...document.querySelectorAll("#shift-list .group")]
    .filter((group) => group.querySelector(`[data-key="shift-${id}"]`))
    .map((group) => group.dataset.key)
    .reverse();
  if (saveData({ ...data, shifts: data.shifts.filter((other) => other.id !== id) })) {
    if (!groups.some(showGroup)) document.querySelector("#shift-list summary").focus();
  }
}

// ---------- Start ----------

// If the app is open in two tabs, reload this one when the other tab saves.
// Reloading also closes open forms, so an old form cannot undo the change.
window.addEventListener("storage", (event) => {
  if (event.key === STORAGE_KEY || event.key === null) location.reload();
});

// A new week may have started, or a planned shift may have finished, while the
// user was away.
document.addEventListener("visibilitychange", refreshIfOutdated);
window.addEventListener("focus", refreshIfOutdated);

loadData();
render();
