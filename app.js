// Saving data, the lists of shifts and workplaces, and their forms.
// User input is always shown with textContent, never as HTML.

const STORAGE_KEY = "shift-tracker";
// Each old version has its own backup, for example "shift-tracker-backup-v1".
// A backup is never changed again.
const backupKey = (version) => `shift-tracker-backup-v${version}`;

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
  renderHome(groups);
  renderShifts(groups);
  renderWorkplaces();
  shownState = currentState();
}

// Changes when a new day starts, or when a shift starts or ends.
function currentState() {
  const count = (test) => data.shifts.filter((shift) => test(shift)).length;
  return `${todayText()} ${count(isPlanned)} ${count(isRunning)}`;
}

function refreshIfOutdated() {
  if (!document.hidden && currentState() !== shownState) render();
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

// A colour never stands alone: the name is always next to it.
function nameWithColour(workplace, tag = "strong") {
  const node = element(tag, "", "named");
  const swatch = element("span", "", "swatch");
  swatch.style.setProperty("--place", colourHex(workplace));
  node.append(swatch, workplace?.name ?? "Unknown workplace");
  return node;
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
  const workplace = findWorkplace(shift.workplaceId);
  const name = placeName(shift);
  const { rosteredStart: start, rosteredEnd: end } = shift;
  const top = element("span", "", "row");
  top.append(nameWithColour(workplace), element("strong", formatHours(countedMinutes(shift)), "amount"));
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

// Finds a shift or week on the open screen, opens the groups around it and moves
// the focus there. Saving builds the lists again, so without this the keyboard
// position is lost.
function showGroup(key) {
  const target = [...byId(topScreen()).querySelectorAll("[data-key]")]
    .find((node) => node.dataset.key === key);
  if (!target) return false;
  if (target.tagName !== "DETAILS") {
    target.focus();
    return true;
  }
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
    card.append(nameWithColour(workplace));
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

// What is in the form now, to see if the user changed something.
function formValues(form) {
  const fields = [...form.elements].filter((field) => field.name);
  return JSON.stringify(fields.map((field) => (field.type === "radio" ? field.checked : readField(field))));
}

// Opens a filled-in form. Going back asks first if the values changed.
function openForm(form, open = openScreen) {
  const { id } = form.closest(".screen");
  const values = formValues(form);
  screenRules[id] = { isForm: true, isChanged: () => formValues(form) !== values };
  open(id);
}

// Returns true if the data was saved. Then the user is back where they came from.
function saveFromForm(form, newData) {
  if (saveData(newData)) {
    leaveForms();
    return true;
  }
  const list = form.querySelector("ul.error");
  list.replaceChildren(element("li", byId("storage-error").textContent));
  list.hidden = false;
  return false;
}

// ---------- Workplaces ----------

for (const { id, name, hex } of COLOURS) {
  const label = element("label", "", "colour");
  const radio = element("input");
  radio.type = "radio";
  radio.name = "colour";
  radio.value = id;
  radio.setAttribute("aria-label", name);
  label.style.setProperty("--place", hex);
  label.append(radio);
  byId("colour-choices").append(label);
}

function showColour() {
  const form = byId("workplace-form");
  const colour = COLOURS.find(({ id }) => id === form.elements.colour.value);
  byId("colour-name").textContent = colour.name;
  form.style.setProperty("--place", colour.hex);
}
byId("workplace-form").addEventListener("input", showColour);

function openWorkplaceForm(id = null) {
  const form = byId("workplace-form");
  const workplace = findWorkplace(id);
  editingId = id;
  form.reset(); // also clears old error messages
  byId("workplace-title").textContent = workplace ? "Edit workplace" : "Add workplace";
  if (workplace) {
    form.elements.name.value = workplace.name;
    // An empty rate is null, and null shows as an empty field.
    for (const type of DAY_TYPES) form.elements[`${type}Rate`].value = workplace[`${type}Rate`];
    form.elements.usualBreak.value = workplace.usualBreak;
  }
  form.elements.colour.value = COLOURS.some(({ id }) => id === workplace?.colour)
    ? workplace.colour
    : nextColour(data.workplaces);
  showColour();
  openForm(form);
}

byId("add-workplace").addEventListener("click", () => openWorkplaceForm());

function readWorkplaceForm() {
  const { elements } = byId("workplace-form");
  const input = { name: readField(elements.name) };
  for (const type of DAY_TYPES) input[`${type}Rate`] = readField(elements[`${type}Rate`]);
  input.usualBreak = readField(elements.usualBreak);
  input.colour = elements.colour.value;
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
  // Start from the old workplace, so its usual shift time is kept. The form does
  // not show it, but pasting still uses it if saved shifts do not help.
  const workplace = {
    usualTime: null, ...old, id: editingId ?? newId(), name: input.name, colour: input.colour,
  };
  for (const type of DAY_TYPES) {
    const rate = input[`${type}Rate`];
    workplace[`${type}Rate`] = rate ? Number(rate) : null;
  }
  workplace.usualBreak = input.usualBreak ? Number(input.usualBreak) : null;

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
  if (topScreen() !== "workplaces-screen") return; // it was opened from home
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

// Returns true if there is a workplace. If not, the user can add one.
async function hasWorkplace() {
  if (data.workplaces.length > 0) return true;
  const add = await ask({
    title: "Add a workplace first",
    text: "Every shift needs a workplace.",
    yes: "Add workplace",
    no: "Not now",
  });
  if (add) openWorkplaceForm();
  return false;
}

// open is openScreen or replaceScreen, see screens.js.
function openShiftForm(id = null, open = openScreen, workplaceId = null) {
  const form = byId("shift-form");
  const shift = findShift(id);
  editingId = id;
  form.reset(); // also clears old error messages
  byId("shift-title").textContent = shift ? "Edit shift" : "Add shift";

  fillWorkplaces(form.elements.workplaceId);
  if (shift) {
    for (const field of SHIFT_FIELDS) form.elements[field].value = shift[field];
  }
  for (const field of TIME_FIELDS) fillTime(...timeSelects(form, field), shift?.[field]);
  if (workplaceId) form.elements.workplaceId.value = workplaceId;
  byId("delete-shift").hidden = !shift;
  openForm(form, open);
}

byId("delete-shift").addEventListener("click", () => deleteShift(editingId));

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
    tellSaved("Shift saved.", [shift]);
  }
});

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
    if (topScreen() === "shifts-screen" && !groups.some(showGroup)) {
      document.querySelector("#shift-list summary").focus();
    }
  }
}

