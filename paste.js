// The "Paste roster" screen: paste a message, check the shifts, then save.
// Uses the reader in roster.js and the helpers in app.js.

// { workplace, found, rows, toAsk, isChanged } while the user checks the shifts
let review = null;

// ---------- Paste ----------

const pasteForm = byId("paste-form");
const reviewForm = byId("review-form");

byId("paste-roster").addEventListener("click", () => {
  pasteForm.reset();
  fillWorkplaces(pasteForm.elements.workplaceId);
  openForm(pasteForm, replaceScreen);
  // Forget the message as soon as the screen closes.
  screenRules["paste-screen"].onClose = () => pasteForm.reset();
  if (pasteForm.elements.workplaceId.value) pasteForm.elements.message.focus();
});

screenRules["review-screen"] = {
  isForm: true,
  isChanged: () => review.isChanged,
  onClose: () => {
    byId("review-list").replaceChildren();
    byId("review-half").replaceChildren();
    review = null;
  },
};
const markChanged = () => { review.isChanged = true; };
reviewForm.addEventListener("input", markChanged);

const pasteFormIsFine = setUpErrors(pasteForm, () => {
  const errors = [];
  if (!pasteForm.elements.workplaceId.value) {
    errors.push({ field: "workplaceId", message: "Choose a workplace." });
  }
  if (!pasteForm.elements.message.value.trim()) {
    errors.push({ field: "message", message: "Paste a roster message." });
  }
  return errors;
});

pasteForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!pasteFormIsFine()) return;
  const workplace = findWorkplace(pasteForm.elements.workplaceId.value);
  const { found, unread } = parseRoster(
    pasteForm.elements.message.value, todayText(), workplace.usualTime,
    data.shifts.filter((shift) => shift.workplaceId === workplace.id)
  );
  showReview(workplace, found, unread);
});

// ---------- Review ----------

function showReview(workplace, found, unread) {
  for (const item of found) {
    item.shift.workplaceId = workplace.id;
    item.shift.breakMinutes = breakFromMessage(item) ?? workplace.usualBreak ?? 0;
    item.action = "";
    item.tick = null; // null means the user has not touched the tick box
  }
  const ofKind = (kind) => found.filter((item) => item.kind === kind);
  const shifts = ofKind("shift");
  const mine = [...shifts, ...ofKind("removed")];
  review = { workplace, found, rows: [], toAsk: mine.filter((item) => item.noAmPm && !item.guess) };
  review.rows = [...shifts.map(foundRow), ...ofKind("removed").map(removedRow)];
  byId("review-half").replaceChildren(...(review.toAsk.length > 0 ? [askAll()] : []));

  const list = byId("review-list");
  list.replaceChildren(...review.rows.map((row) => row.node), ...ofKind("open").map(openCard));
  if (unread.length > 0) {
    const lines = element("ul", "", "notes");
    lines.append(...unread.map(({ text, reason }) => element("li", `"${text}": ${reason}`)));
    const card = element("div", "", "card");
    card.append(element("strong", "Could not read"), lines);
    list.append(card);
  }

  byId("review-title").textContent =
    `${shifts.length} ${shifts.length === 1 ? "shift" : "shifts"} found for ${workplace.name}`;
  byId("review-empty").hidden = shifts.length > 0;
  byId("review-add").hidden = shifts.length > 0;
  reviewForm.querySelector("ul.error").hidden = true;
  reviewForm.style.setProperty("--place", colourHex(workplace));
  updateReview();
  openScreen("review-screen");
}

// ---------- AM or PM ----------

// Two large buttons. show(half) marks "am", "pm" or none as chosen.
function halfButtons(name, onChoose) {
  const node = element("div", "", "am-pm");
  node.setAttribute("role", "group");
  node.setAttribute("aria-label", `AM or PM, ${name}`);
  const buttons = ["am", "pm"].map((half) => {
    const button = element("button", half.toUpperCase());
    button.type = "button";
    button.addEventListener("click", () => onChoose(half));
    return { half, button };
  });
  node.append(...buttons.map(({ button }) => button));
  const show = (chosen) => {
    for (const { half, button } of buttons) button.setAttribute("aria-pressed", half === chosen);
  };
  return { node, show };
}

// One choice for all shifts the app has no idea about. A choice the user made
// for one shift stays.
function askAll() {
  const node = element("div", "", "card");
  const open = () => review.toAsk.filter((item) => item.noAmPm && item.guess?.from !== "user");
  const buttons = halfButtons("all shifts without am or pm", (half) => {
    for (const item of open()) chooseHalf(item, half, "all");
    updateReview();
  });
  node.append(
    element("strong", "Do these shifts start in the AM or PM?"),
    element("p", "The message does not say it. One tap sets all of them.", "hint"),
    buttons.node
  );
  review.updateAskAll = () => {
    const items = open();
    node.hidden = items.length === 0;
    buttons.show(items[0]?.guess?.half);
  };
  return node;
}

function chooseHalf(item, half, from) {
  setHalf(item, half, from);
  markChanged();
  if (item.tick) item.tick = null; // the tick was for the old times
  review.rows.find((row) => row.item === item).refill();
}

// The AM and PM buttons of one shift.
function ownHalfButtons(item) {
  const text = item.noAmPm?.text ?? "";
  return halfButtons(`shift ${text}`, (half) => {
    chooseHalf(item, half, "user");
    updateReview();
  });
}

// ---------- Review cards ----------

// noAmPm is given if the message has no am or pm. Then its own times are shown
// until AM or PM is chosen.
function describeShift({ date, rosteredStart: start, rosteredEnd: end }, noAmPm = null) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date) ? formatDate(date) : "No date";
  return `${day}, ${start && end ? formatTimes(start, end) : noAmPm?.text ?? "no times"}`;
}

function openCard(item) {
  const card = element("div", "", "card");
  const { date } = item.shift;
  card.append(
    element("strong", describeShift(item.noAmPm ? { date } : item.shift, item.noAmPm)),
    element("p", "Open shift, not yours yet"),
    element("p", `From the message: ${item.text}`, "hint")
  );
  return card;
}

// A tick box with a text that can change.
function tickBox(onChange) {
  const label = element("label", "", "choice");
  const box = element("input");
  const text = element("strong");
  box.type = "checkbox";
  box.addEventListener("change", () => onChange(box.checked));
  label.append(box, text);
  return { label, box, text };
}

// A removed shift is never added. If it is saved, the user can delete it.
function removedRow(item) {
  const node = element("div", "", "card");
  const content = element("div");
  const half = ownHalfButtons(item);
  node.append(content);
  if (item.noAmPm) node.append(half.node);
  const row = { node, item, ticked: false, deleteId: null, update: () => half.show(item.guess?.half) };
  row.refill = () => {
    row.deleteId = null;
    content.replaceChildren(...removedContent(item, row));
  };
  row.refill();
  return row;
}

function removedContent(item, row) {
  const saved = data.shifts.find(
    (shift) => shift.workplaceId === item.shift.workplaceId && sameTimes(shift, item.shift)
  );
  if (!saved) {
    const isUnclear = item.noAmPm && !item.guess;
    return [
      element("strong", describeShift(item.shift, item.noAmPm)),
      element("p", isUnclear
        ? "Removed shift. Choose AM or PM to find it in your saved shifts."
        : "Removed shift. It is not in your saved shifts, so there is nothing to delete."),
    ];
  }
  const { label, text } = tickBox((ticked) => {
    row.deleteId = ticked ? saved.id : null;
    updateReview();
  });
  text.textContent = `Delete saved shift: ${describeShift(saved)}`;
  return [label, element("p", "The message says this shift was removed.")];
}

// Creates a label with a field in it.
function labelled(text, field) {
  const label = element("label", text);
  label.append(field);
  return label;
}

// Returns the box with the fields, and a function to fill in another time.
function timeFields(name, onChange) {
  const box = element("div", "", "time");
  const hour = element("select");
  const minute = element("select");
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", `${name} time`);
  box.append(element("span", name), labelled("Hour", hour), labelled("Minute", minute));
  box.addEventListener("input", () => onChange(readTime(hour, minute)));
  return { box, fill: (time) => fillTime(hour, minute, time) };
}

// One found shift: tick box, notes, a choice if the date is taken, and fields.
function foundRow(item) {
  const { shift } = item;
  const node = element("div", "", "card");
  const tick = tickBox((ticked) => {
    item.tick = ticked;
    updateReview();
  });
  const notes = element("ul", "", "notes");
  const breakField = element("input");
  const dateField = element("input");
  const row = { node, item, ticked: false, replaced: undefined };

  // The break follows the message, then the replaced shift, then the workplace.
  const fillBreak = () => {
    if (item.breakEdited) return;
    shift.breakMinutes = breakFromMessage(item) ?? row.replaced?.breakMinutes ??
      review.workplace.usualBreak ?? 0;
    breakField.value = shift.breakMinutes;
  };

  const action = element("select");
  const actionLabel = labelled("You already have a shift on this date", action);
  let actionIds = "";
  action.addEventListener("input", () => {
    item.action = action.value;
    item.tick = null; // choosing is enough, no extra tap on the tick box
    updateReview();
    fillBreak();
    updateReview();
  });
  const fillActions = (sameDay) => {
    actionLabel.hidden = sameDay.length === 0;
    const ids = sameDay.map(({ id }) => id).join();
    if (ids === actionIds) return;
    actionIds = ids;
    item.action = "";
    action.replaceChildren(
      new Option("Choose", ""),
      ...sameDay.map((saved) =>
        new Option(`Replace ${formatTimes(saved.rosteredStart, saved.rosteredEnd)}`, saved.id)),
      new Option("Add as another shift", "add")
    );
  };

  dateField.type = "date";
  dateField.value = shift.date;
  dateField.addEventListener("input", () => {
    shift.date = readField(dateField);
    updateReview();
  });
  breakField.type = "number";
  breakField.min = 0;
  breakField.inputMode = "numeric";
  breakField.value = shift.breakMinutes;
  breakField.addEventListener("input", () => {
    const text = readField(breakField);
    item.breakEdited = true;
    shift.breakMinutes = Number.isNaN(Number(text)) ? text : Number(text);
    updateReview();
  });
  const onTime = (field) => (time) => {
    shift[field] = time;
    if (shift.rosteredStart && shift.rosteredEnd) item.noAmPm = item.guess = null; // the user decided
    fillBreak();
    updateReview();
  };

  const start = timeFields("Start", onTime("rosteredStart"));
  const end = timeFields("End", onTime("rosteredEnd"));
  const details = element("details");
  details.append(
    element("summary", "Change date, time or break"),
    labelled("Date the shift starts", dateField),
    start.box,
    end.box,
    labelled("Unpaid break (minutes)", breakField)
  );
  const half = ownHalfButtons(item);
  node.append(tick.label, half.node, notes, actionLabel, details);

  const showTimes = () => {
    start.fill(shift.rosteredStart);
    end.fill(shift.rosteredEnd);
    // Open if something must be chosen here.
    details.open = !shift.date;
  };
  showTimes();

  // Shows the new times after the user chose AM or PM.
  row.refill = () => {
    showTimes();
    fillBreak();
  };

  row.update = () => {
    const result = checkFound(item, review.found, data.shifts, data.workplaces);
    half.node.hidden = !item.noAmPm;
    half.show(item.guess?.half);
    fillActions(result.sameDay);
    row.replaced = result.replaced;
    row.ticked = result.canTick && (item.tick ?? result.isClean);
    tick.box.disabled = !result.canTick;
    tick.box.checked = row.ticked;

    const isValid = result.errors.length === 0;
    tick.text.textContent = describeShift(shift, item.noAmPm) +
      (isValid ? `, ${formatHours(countedMinutes(shift))}` : "");
    const breakText = !isValid ? [] : [
      breakFromMessage(item) !== null && !item.breakEdited
        ? `Unpaid break: ${shift.breakMinutes} min, from the hours in the message`
        : `Unpaid break: ${shift.breakMinutes} min`,
    ];
    const lines = [
      ...(result.isSaved ? ["Already added"] : []), ...breakText, ...result.notes,
    ].map((text) => element("li", text));
    // AM or PM comes first, so do not ask for the times here too.
    const errors = item.noAmPm && !item.guess ? [] : result.errors;
    const problems = [...errors, ...result.warnings].map((text) => element("li", `Check: ${text}`, "error"));
    notes.replaceChildren(...lines, ...problems);
  };
  return row;
}

function updateReview() {
  for (const row of review.rows) row.update();
  review.updateAskAll?.();
  const ticked = review.rows.filter((row) => row.ticked);
  const deleted = review.rows.filter((row) => row.deleteId);
  const minutes = ticked.reduce((sum, { item }) => sum + countedMinutes(item.shift), 0);
  const count = `${ticked.length} ${ticked.length === 1 ? "shift" : "shifts"}`;

  const total = `Ticked: ${count}, ${formatHours(minutes)}`;
  // Only update on a change, so screen readers do not repeat it.
  if (byId("review-total").textContent !== total) byId("review-total").textContent = total;
  byId("review-save").textContent = `Save ${count}${deleted.length > 0 ? `, delete ${deleted.length}` : ""}`;
  byId("review-save").disabled = ticked.length + deleted.length === 0;
}

byId("review-add").addEventListener("click", () => {
  openShiftForm(null, openScreen, review.workplace.id);
});

reviewForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const deleteIds = review.rows.map((row) => row.deleteId).filter(Boolean);
  let shifts = data.shifts.filter((shift) => !deleteIds.includes(shift.id));
  const savedIds = [];
  for (const { ticked, item, replaced } of review.rows) {
    if (!ticked) continue;
    const shift = { ...replaced, ...item.shift, id: replaced?.id ?? newId() };
    shift.rate = rateForShift(shift, replaced, review.workplace, todayText());
    shifts = addOrReplace(shifts, shift);
    savedIds.push(shift.id);
  }
  if (!saveFromForm(reviewForm, { ...data, shifts })) return;
  // The focus ends on the first new shift, if this screen shows it.
  for (const id of [...savedIds].reverse()) showGroup(`shift-${id}`);
  const count = savedIds.length;
  tellSaved(
    [count > 0 && `${count} ${count === 1 ? "shift" : "shifts"} saved.`,
      deleteIds.length > 0 && `${deleteIds.length} deleted.`].filter(Boolean).join(" "),
    savedIds.map(findShift)
  );
});
