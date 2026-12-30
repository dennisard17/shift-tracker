// The "Paste roster" screen: paste a message, check the shifts, then save.
// Uses the reader in roster.js and the helpers in app.js.

// While the user checks the shifts: { workplace, found, rows, usualTime }.
// usualTime is how times without am/pm are read now. It is remembered only on Save.
let review = null;

// ---------- Paste ----------

const pasteForm = byId("paste-form");
const reviewForm = byId("review-form");

function showStep(form) {
  pasteForm.hidden = form !== pasteForm;
  reviewForm.hidden = form !== reviewForm;
}

byId("paste-roster").addEventListener("click", () => {
  if (!hasWorkplace()) return;
  showMessage("");
  pasteForm.reset();
  fillWorkplaces(pasteForm.elements.workplaceId);
  showStep(pasteForm);
  byId("paste-dialog").showModal();
  if (pasteForm.elements.workplaceId.value) pasteForm.elements.message.focus();
});

// Forget the message as soon as the screen closes.
byId("paste-dialog").addEventListener("close", () => {
  if (byId("paste-dialog").open) return; // opened again before this event came
  pasteForm.reset();
  byId("review-list").replaceChildren();
  byId("review-usual").replaceChildren();
  review = null;
});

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
    pasteForm.elements.message.value, todayText(), workplace.usualTime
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
  const shifts = found.filter((item) => item.kind === "shift");
  review = { workplace, found, unread, usualTime: workplace.usualTime, rows: [] };
  review.shiftRows = shifts.map(foundRow);
  showReviewList();

  byId("review-title").textContent =
    `${shifts.length} ${shifts.length === 1 ? "shift" : "shifts"} found for ${workplace.name}`;
  byId("review-empty").hidden = shifts.length > 0;
  byId("review-add").hidden = shifts.length > 0;
  reviewForm.querySelector("ul.error").hidden = true;
  showStep(reviewForm);
  byId("review-title").focus();
}

function showReviewList() {
  const { found, unread, shiftRows } = review;
  const ofKind = (kind) => found.filter((item) => item.kind === kind);
  review.rows = [...shiftRows, ...ofKind("removed").map(removedRow)];

  const list = byId("review-list");
  list.replaceChildren(...review.rows.map((row) => row.node), ...ofKind("open").map(openCard));
  if (unread.length > 0) {
    const lines = element("ul", "", "notes");
    lines.append(...unread.map(({ text, reason }) => element("li", `"${text}": ${reason}`)));
    const card = element("div", "", "card");
    card.append(element("strong", "Could not read"), lines);
    list.append(card);
  }
  showUsualTime();
  updateReview();
}

// ---------- Day or evening ----------

const otherTime = (usualTime) => (usualTime === "day" ? "evening" : "day");

// True while the user still has to choose day or evening for this item.
const isWaiting = (item) => Boolean(item.noAmPm) && review.usualTime === null;

// Asks "day or evening?" once, or says how the times were read.
function showUsualTime() {
  const { found, workplace, usualTime } = review;
  const box = byId("review-usual");
  box.hidden = !found.some((item) => item.noAmPm && item.kind !== "open");

  const buttons = element("div", "", "buttons");
  const addButton = (text, choice) => {
    const button = element("button", text);
    button.type = "button";
    button.addEventListener("click", () => chooseUsualTime(choice));
    buttons.append(button);
  };
  if (usualTime === null) {
    buttons.classList.add("large");
    addButton("Day", "day");
    addButton("Evening", "evening");
    box.replaceChildren(
      element("strong", "Are these shifts day or evening?"),
      element("p", "The message has no am or pm.", "hint"),
      buttons
    );
    return;
  }
  let text = `Read as ${usualTime}`;
  if (usualTime === workplace.usualTime) text += ", like last time";
  else if (workplace.usualTime) text += ", for this message only";
  const note = element("strong", text);
  note.tabIndex = -1;
  addButton(`Switch to ${otherTime(usualTime)}`, otherTime(usualTime));
  box.replaceChildren(note, buttons);
}

// Fills in all shifts without am/pm at once. Times the user chose stay.
function chooseUsualTime(usualTime) {
  review.usualTime = usualTime;
  for (const item of review.found) readAs(item, usualTime);
  for (const row of review.shiftRows) row.refill();
  showReviewList();
  byId("review-usual").querySelector("[tabindex]").focus();
}

// ---------- Review cards ----------

function describeShift({ date, rosteredStart: start, rosteredEnd: end }) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date) ? formatDate(date) : "No date";
  return `${day}, ${start && end ? formatTimes(start, end) : "no times"}`;
}

function openCard(item) {
  const card = element("div", "", "card");
  card.append(
    element("strong", describeShift(item.shift)),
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
  const saved = data.shifts.find(
    (shift) => shift.workplaceId === item.shift.workplaceId && sameTimes(shift, item.shift)
  );
  const node = element("div", "", "card");
  if (!saved) {
    node.append(
      element("strong", describeShift(item.shift)),
      element("p", "Removed shift. It is not in your saved shifts, so there is nothing to delete.")
    );
    return { node, update: () => {} };
  }
  const row = {
    node,
    deleteId: null,
    update: () => {},
  };
  const { label, text } = tickBox((ticked) => {
    row.deleteId = ticked ? saved.id : null;
    updateReview();
  });
  text.textContent = `Delete saved shift: ${describeShift(saved)}`;
  node.append(label, element("p", "The message says this shift was removed."));
  return row;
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
    item.guessed = null; // the user decided
    if (shift.rosteredStart && shift.rosteredEnd) item.noAmPm = null;
    if (review.usualTime === null) showUsualTime(); // maybe no longer needed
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
  node.append(tick.label, notes, actionLabel, details);

  const showTimes = () => {
    start.fill(shift.rosteredStart);
    end.fill(shift.rosteredEnd);
    // Open if something must be chosen here.
    details.open = !isWaiting(item) && (!shift.date || !shift.rosteredStart);
  };
  showTimes();

  // Shows new times after the user chose day or evening.
  row.refill = () => {
    if (!item.noAmPm) return;
    if (item.tick) item.tick = null; // the tick was for the old times
    showTimes();
    fillBreak();
  };

  row.update = () => {
    const result = checkFound(item, review.found, data.shifts, data.workplaces);
    fillActions(result.sameDay);
    row.replaced = result.replaced;
    row.ticked = result.canTick && (item.tick ?? result.isClean);
    tick.box.disabled = !result.canTick;
    tick.box.checked = row.ticked;

    const isValid = result.errors.length === 0;
    tick.text.textContent = describeShift(shift) +
      (isValid ? `, ${formatHours(countedMinutes(shift))}` : "");
    const breakText = !isValid ? [] : [
      breakFromMessage(item) !== null && !item.breakEdited
        ? `Unpaid break: ${shift.breakMinutes} min, from the hours in the message`
        : `Unpaid break: ${shift.breakMinutes} min`,
    ];
    const lines = [
      ...(result.isSaved ? ["Already added"] : []), ...breakText, ...result.notes,
    ].map((text) => element("li", text));
    // The question above comes first, so do not ask for the times here too.
    const errors = isWaiting(item) ? [] : result.errors;
    const problems = [...errors, ...result.warnings].map((text) => element("li", `Check: ${text}`, "error"));
    notes.replaceChildren(...lines, ...problems);
  };
  return row;
}

function updateReview() {
  for (const row of review.rows) row.update();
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

byId("review-back").addEventListener("click", () => {
  showStep(pasteForm);
  pasteForm.elements.message.focus();
});

byId("review-add").addEventListener("click", () => {
  const { id } = review.workplace;
  byId("paste-dialog").close();
  openShiftForm();
  byId("shift-form").elements.workplaceId.value = id;
});

// Tells the user what the app remembers for this workplace.
function showRemembered(name, usualTime) {
  showMessage(`Saved. Next time, ${name} is read as ${usualTime}. You can change this in Workplaces.`);
}

const withUsualTime = (id, usualTime) =>
  data.workplaces.map((workplace) => (workplace.id === id ? { ...workplace, usualTime } : workplace));

reviewForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const { workplace, usualTime } = review; // closing the screen clears the review
  const isFirstAnswer = usualTime !== null && workplace.usualTime === null;
  const isSwitched = usualTime !== workplace.usualTime && !isFirstAnswer;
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
  const workplaces = isFirstAnswer ? withUsualTime(workplace.id, usualTime) : data.workplaces;
  if (!saveFromForm(reviewForm, { ...data, workplaces, shifts })) return;

  // Open the groups of all new shifts. The focus ends on the first one.
  const showSaved = () => {
    for (const id of [...savedIds].reverse()) showGroup(`shift-${id}`);
    if (savedIds.length === 0) byId("paste-roster").focus();
  };
  showSaved();
  if (isFirstAnswer) showRemembered(workplace.name, usualTime);
  if (!isSwitched) return;

  const remember = await ask({
    title: `Read ${workplace.name} as ${usualTime} next time too?`,
    text: `Your shifts are saved. This is only for messages without am or pm.`,
    yes: `Yes, use ${usualTime}`,
    no: `No, keep ${workplace.usualTime}`,
  });
  if (remember && saveData({ ...data, workplaces: withUsualTime(workplace.id, usualTime) })) {
    showSaved();
    showRemembered(workplace.name, usualTime);
  }
});
