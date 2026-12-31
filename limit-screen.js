// The work hour limit: its card on home, its own screen and the warning before
// saving. Uses the rules in limit.js and the helpers in app.js and home.js.

const ROSTERED_ONLY = "Rostered hours only. Actual hours can be higher.";
const PARTLY = "partly in your limit dates, please check";

const fullDate = (date) => formatDay(date, { day: "numeric", month: "short", year: "numeric" });

// ---------- Home ----------

function renderLimit() {
  const { limit } = data;
  const isOn = isLimitOn(limit);
  byId("limit-state").textContent = !limit ? "" : isOn ? `${formatHours(limit.hours * 60)} per 2 weeks` : "Off";
  const { current, over } = isOn ? homeLimit(data.shifts, limit) : { current: null, over: [] };
  byId("limit-over").replaceChildren(...(over.length > 0 ? [overCard(over)] : []));

  // A period that is over is already in the card at the top.
  const parts = current && !current.isOver ? [currentCard(current)] : [];
  const note = isOn ? limitDatesNote(limit.ranges, todayText()) : null;
  if (note?.kind === "ended") parts.push(endedNote(note.date));
  if (note?.kind === "later" && !current) {
    parts.push(limitButton(`Next limit dates start on ${fullDate(note.date)}`, "text-button"));
  }
  if (limit && !isOn) parts.push(limitButton("Work hour limit is off", "text-button"));
  byId("limit-now").replaceChildren(...parts);
}

// Opens the limit screen. As the title of a card, the whole card can be tapped.
function limitButton(text, className) {
  const button = element("button", text, className);
  button.type = "button";
  button.addEventListener("click", openLimitForm);
  return button;
}

function limitTitle(text) {
  const title = element("h2");
  title.append(limitButton(text, "card-link"));
  return title;
}

function endedNote(date) {
  const card = element("div", "", "card limit-note");
  card.append(
    element("p", `Your limit dates ended on ${fullDate(date)}.`),
    limitButton("Add new dates?", "text-button")
  );
  return card;
}

function currentCard(period) {
  const card = element("div", "", "card limit-card");
  const top = element("div", "", "row");
  top.append(limitTitle("Work hour limit"), element("span", limitDates(period), "muted"));
  card.append(
    top,
    element("strong", `${limitTotal(period)}, ${shortHours(period.maximum - period.minutes).replace(" h", "")} left`, "limit-total"),
    limitBar(period),
    ...periodNotes(period),
    element("p", ROSTERED_ONLY, "hint")
  );
  return card;
}

function overCard([first, ...others]) {
  const card = element("section", "", "card limit-card over");
  card.setAttribute("aria-label", "Over your work hour limit");
  card.append(
    limitTitle(`Over your limit by ${exactTime(first.minutes - first.maximum)}`),
    element("p", limitDates(first), "soft"),
    element("strong", limitTotal(first), "limit-total"),
    limitBar(first),
    ...periodNotes(first)
  );
  if (others.length > 0) card.append(element("p", "Also over:"), periodList(others));
  card.append(element("p", ROSTERED_ONLY, "hint"));
  return card;
}

function periodNotes({ minutes, isPart, includesPlanned }) {
  const kind = includesPlanned ? "Includes planned shifts" : "Worked";
  return [
    element("p", minutes === 0 ? "No shifts in these 2 weeks" : kind, "soft"),
    ...(isPart ? [element("p", PARTLY[0].toUpperCase() + PARTLY.slice(1), "soft")] : []),
  ];
}

// One line per period: "25 Jan - 7 Feb 2027: 50 of 48 hours". Only the first
// two, so the warning does not cover the shifts on a small phone.
function periodList(periods) {
  const list = element("ul", "", "notes");
  const shown = periods.slice(0, 2);
  list.append(...shown.map((period) => element("li",
    `${limitDates(period)}: ${limitTotal(period)}${period.isPart ? `, ${PARTLY}` : ""}`)));
  const more = periods.length - shown.length;
  if (more > 0) list.append(element("li", `and ${more} more`));
  return list;
}

// Only a picture of the numbers in the text. The part over the limit is red.
function limitBar({ minutes, maximum, isOver }) {
  const bar = element("div", "", isOver ? "limit-bar over" : "limit-bar");
  const fill = element("span");
  fill.style.width = `${isOver ? (maximum / minutes) * 100 : (minutes / maximum) * 100}%`;
  bar.append(fill);
  bar.setAttribute("aria-hidden", "true");
  return bar;
}

// ---------- Before saving ----------

// Shows which periods go over the limit with these shifts. Returns true if any.
function showLimitWarning(id, newShifts) {
  const periods = newlyOver(data.shifts, newShifts, data.limit);
  const node = byId(id);
  const state = JSON.stringify(periods);
  // Only update on a change, so screen readers do not repeat it.
  if (node.dataset.state !== state) {
    node.dataset.state = state;
    const hasPlanned = periods.some(({ includesPlanned }) => includesPlanned);
    node.replaceChildren(...(periods.length === 0 ? [] : [
      element("strong", "Over your work hour limit"),
      periodList(periods),
      element("p", `${hasPlanned ? "Includes planned shifts. " : ""}${ROSTERED_ONLY}`, "hint"),
    ]));
  }
  return periods.length > 0;
}

// ---------- The limit screen ----------

const limitForm = byId("limit-form");
let rangeCount = 0; // gives every pair of date fields its own names

function openLimitForm() {
  const { limit } = data;
  limitForm.reset(); // also clears old error messages
  limitForm.elements.isOn.checked = isLimitOn(limit);
  limitForm.elements.hours.value = limit?.hours ?? "";
  byId("limit-ranges").replaceChildren(...(limit?.ranges ?? []).map(rangeCard));
  nameRanges();
  openForm(limitForm);
}
byId("open-limit").addEventListener("click", openLimitForm);

function rangeCard({ from, to } = { from: "", to: "" }) {
  const card = element("div", "", "card");
  card.setAttribute("role", "group");
  rangeCount += 1;
  const dateField = (name, value) => {
    const field = element("input");
    field.type = "date";
    field.name = `${name}-${rangeCount}`;
    field.value = value;
    return field;
  };
  const fields = element("div", "", "range-dates");
  fields.append(labelled("First day", dateField("from", from)), labelled("Last day", dateField("to", to)));
  const top = element("div", "", "row");
  const remove = element("button", "Remove", "text-button");
  remove.type = "button";
  remove.addEventListener("click", () => {
    card.remove();
    nameRanges();
    limitForm.dispatchEvent(new Event("input")); // errors of these dates go away
    byId("add-range").focus();
  });
  top.append(element("strong"), remove);
  card.append(top, fields);
  return card;
}

// "Dates 1", "Dates 2", also after one was removed.
function nameRanges() {
  [...byId("limit-ranges").children].forEach((card, index) => {
    const name = `Dates ${index + 1}`;
    card.setAttribute("aria-label", name);
    card.querySelector("strong").textContent = name;
    card.querySelector("button").setAttribute("aria-label", `Remove ${name.toLowerCase()}`);
  });
}

byId("add-range").addEventListener("click", () => {
  const card = rangeCard();
  byId("limit-ranges").append(card);
  nameRanges();
  card.querySelector("input").focus();
});

function readLimitForm() {
  return {
    isOn: limitForm.elements.isOn.checked,
    hours: readField(limitForm.elements.hours),
    ranges: [...byId("limit-ranges").children].map((card) => {
      const [from, to] = card.querySelectorAll("input");
      return { from: readField(from), to: readField(to), fields: { from: from.name, to: to.name } };
    }),
  };
}

const limitFormIsFine = setUpErrors(limitForm, () => checkLimit(readLimitForm()));

limitForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!limitFormIsFine()) return;
  const { isOn, hours, ranges } = readLimitForm();
  const isEmpty = !isOn && hours === "" && ranges.length === 0;
  const limit = isEmpty ? null : {
    isOn,
    hours: hours === "" ? null : Number(hours),
    ranges: ranges.map(({ from, to }) => ({ from, to })),
  };
  if (saveFromForm(limitForm, { ...data, limit })) tellSaved("Work hour limit saved.");
});
