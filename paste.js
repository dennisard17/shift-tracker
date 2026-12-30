// The "Paste roster" screen: paste a message, check the shifts, then save.
// Uses the reader in roster.js and the helpers in app.js.

let review = null; // { workplace, rows } while the user checks the shifts

// ---------- Paste ----------

const pasteForm = byId("paste-form");
const reviewForm = byId("review-form");

function showStep(form) {
  pasteForm.hidden = form !== pasteForm;
  reviewForm.hidden = form !== reviewForm;
}

byId("paste-roster").addEventListener("click", () => {
  if (!hasWorkplace()) return;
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
  const ofKind = (kind) => found.filter((item) => item.kind === kind);
  const shifts = ofKind("shift");
  review = {
    workplace,
    shifts,
    rows: [...shifts.map(foundRow), ...ofKind("removed").map(removedRow)],
  };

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
  showStep(reviewForm);
  updateReview();
  byId("review-title").focus();
}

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

function timeFields(name, time, onChange) {
  const box = element("div", "", "time");
  const hour = element("select");
  const minute = element("select");
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", `${name} time`);
  fillTime(hour, minute, time);
  box.append(element("span", name), labelled("Hour", hour), labelled("Minute", minute));
  box.addEventListener("input", () => onChange(readTime(hour, minute)));
  return box;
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
    fillBreak();
    updateReview();
  };

  const details = element("details");
  details.append(
    element("summary", "Change date, time or break"),
    labelled("Date the shift starts", dateField),
    timeFields("Start", shift.rosteredStart, onTime("rosteredStart")),
    timeFields("End", shift.rosteredEnd, onTime("rosteredEnd")),
    labelled("Unpaid break (minutes)", breakField)
  );
  details.open = !shift.date || !shift.rosteredStart; // something must be chosen
  node.append(tick.label, notes, actionLabel, details);

  row.update = () => {
    const result = checkFound(item, review.shifts, data.shifts, data.workplaces);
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
    const problems = [...result.errors, ...result.warnings].map((text) => element("li", `Check: ${text}`, "error"));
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
  // Open the groups of all new shifts. The focus ends on the first one.
  for (const id of savedIds.reverse()) showGroup(`shift-${id}`);
  if (savedIds.length === 0) byId("paste-roster").focus();
});
