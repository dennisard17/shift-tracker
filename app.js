// Saving data, the lists of shifts and workplaces, and the workplace form.
// User input is always shown with textContent, never as HTML.

// ---------- Saved data ----------

const emptyData = () => ({ version: DATA_VERSION, workplaces: [], shifts: [], limit: null });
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

// sync-screen.js changes these. Without it the app saves only on this device.
const saveHooks = {
  before: (old, changed) => changed, // returns what to save
  after: () => {},
  elsewhere: () => location.reload(), // another tab saved
};

// Saves first and only then updates the page. Returns false if saving failed.
function saveData(newData) {
  if (!canSave) return false;
  let saved;
  try {
    saved = saveHooks.before(data, newData);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  } catch {
    showStorageError("Your change was not saved. This browser is blocking storage or it is full.");
    return false;
  }
  data = saved;
  byId("storage-error").hidden = true;
  render();
  saveHooks.after();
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
  renderMonth();
  renderOverlaps();
  renderLimit();
  renderEarnings();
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
    const group = shiftGroup(`month-${month}`, `Weeks starting in ${formatMonth(month)}`, weeks.flatMap((week) => week.shifts));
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
    (total.includesPlanned ? ", includes planned shifts" : "") +
    (total.includesOverlap ? ", includes overlapping shifts" : "");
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
    .find((node) => node.dataset.key === key && !node.closest("[hidden]"));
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
    card.append(...rateLines(workplace).map((text) => element("p", text)));
    card.append(
      actions(workplace.name,
        () => openWorkplaceForm(workplace.id), () => deleteWorkplace(workplace.id))
    );
    list.append(card);
  }
}

function rateLines(workplace) {
  const weekday = rateFor(workplace, "weekday");
  const isSame = (type) => rateFor(workplace, type) === weekday;
  const line = (type) => `${DAY_NAMES[type]}: ${formatRate(rateFor(workplace, type))} per hour`;
  if (isSame("saturday") && isSame("sunday")) return [line("weekday"), "Weekend same as weekday"];
  return [
    line("weekday"),
    ...["saturday", "sunday"].map((type) => (isSame(type) ? `${DAY_NAMES[type]} same as weekday` : line(type))),
  ];
}

// ---------- Forms ----------

let editingId = null; // null means we are adding something new

// Reads a field. The browser gives "" for half-typed input such as "12/--/2027",
// so we return "invalid" to show an error instead of ignoring it.
function readField(field) {
  return field.validity.badInput ? "invalid" : field.value.trim();
}

// The field to mark and focus. For buttons this is the first one. A hidden
// field, such as the date, has buttons in a box with data-for.
function findField(form, name) {
  const field = form.querySelector(`[name="${name}"]`);
  return field.closest("[hidden]") ? form.querySelector(`[data-for="${name}"] input`) : field;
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
  return JSON.stringify(fields.map((field) => (/radio|checkbox/.test(field.type) ? field.checked : readField(field))));
}

// Opens a filled-in form. Going back asks first if the values changed.
function openForm(form, open = openScreen) {
  const { id } = form.closest(".screen");
  const values = formValues(form);
  screenRules[id] = { isForm: true, isChanged: () => formValues(form) !== values };
  open(id);
}

// Returns true if the data was saved. Then the user is back where they came
// from, unless leave opens another screen.
function saveFromForm(form, newData, leave = leaveForms) {
  if (saveData(newData)) {
    leave();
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

let afterWorkplace; // what to do after saving, see openWorkplaceForm

// With onSaved(id), saving goes on with that instead of going back.
function openWorkplaceForm(id = null, onSaved = null) {
  const form = byId("workplace-form");
  const workplace = findWorkplace(id);
  editingId = id;
  afterWorkplace = onSaved;
  byId("workplace-first").hidden = !onSaved;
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
  }, afterWorkplace ? () => afterWorkplace(workplace.id) : leaveForms);
  if (saved) focusWorkplace(workplace.id);
});

// Moves the focus to the workplace's Edit button, or to "Add workplace".
function focusWorkplace(id) {
  const card = [...byId("workplace-list").children].find((node) => node.dataset.id === id);
  if (topScreen() !== "workplaces-screen") return; // it goes on to another screen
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
