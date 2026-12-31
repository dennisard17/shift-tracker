// Adding shifts from a message: paste (step 1), check the shifts (step 2), done.
// Uses the reader in roster.js and the helpers in app.js and controls.js.

// { workplace, found, rows, toAsk, startsDiffer, isChanged } while the user checks the shifts
let review = null;

// ---------- Paste ----------

const pasteForm = byId("paste-form");
const reviewForm = byId("review-form");

function openPasteForm(open = openScreen, workplaceId = "") {
  pasteForm.reset();
  fillWorkplaces(pasteForm, workplaceId);
  openForm(pasteForm, open);
  // Forget the message as soon as the screen closes.
  screenRules["paste-screen"].onClose = () => pasteForm.reset();
}

// This screen stays open below the new one, so going back shows the same text.
byId("type-shift").addEventListener("click", () => {
  openShiftForm(null, openScreen, readChoice(pasteForm, "workplaceId"));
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
  if (!readChoice(pasteForm, "workplaceId")) {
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
  const workplace = findWorkplace(readChoice(pasteForm, "workplaceId"));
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
  const toAsk = mine.filter((item) => item.noAmPm && !item.guess);
  const startsDiffer = new Set(toAsk.map(({ noAmPm }) => noAmPm.startText)).size > 1;
  review = { workplace, found, rows: [], toAsk, startsDiffer };
  review.rows = [...shifts.map(foundRow), ...ofKind("removed").map(removedRow)];
  byId("review-half").hidden = review.toAsk.length === 0;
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

  byId("review-title").textContent = mine.length > 0 ? "Is this right?" : "No shifts found";
  byId("review-place").replaceChildren(nameWithColour(
    { ...workplace, name: `${countShifts(shifts.length)} at ${workplace.name}` }, "span"
  ));
  byId("review-empty").hidden = shifts.length > 0;
  byId("review-add").hidden = shifts.length > 0;
  reviewForm.querySelector("ul.error").hidden = true;
  reviewForm.style.setProperty("--place", colourHex(workplace));
  updateReview();
  openScreen("review-screen");
}

// ---------- AM or PM ----------

// Two buttons. show(half) marks "am", "pm" or none as chosen.
function halfButtons(name, className, onChoose) {
  const node = element("div", "", className);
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

const needsHalf = (item) => Boolean(item.noAmPm && !item.guess);

// One question for all shifts the app has no idea about. It goes away when they
// all have an answer. After that, each shift has its own small switch.
function askAll() {
  const node = element("div", "", "ask-card");
  const open = () => review.toAsk.filter(needsHalf);
  const buttons = halfButtons("all shifts without am or pm", "ask-buttons", (half) => {
    for (const item of open()) chooseHalf(item, half, "all");
    updateReview();
    focusTitle(); // the button that had the focus is gone
  });
  const title = element("strong");
  const hint = element("p");
  node.append(title, buttons.node, hint);
  review.updateAskAll = () => {
    const items = open();
    byId("review-half").hidden = items.length === 0;
    if (items.length === 0) return;
    title.textContent = askHalfText(items);
    hint.hidden = items.length === 1;
    hint.textContent = `One tap fills in all ${items.length}.` +
      (review.startsDiffer ? " Or choose for each shift below." : "");
  };
  return node;
}

function chooseHalf(item, half, from) {
  setHalf(item, half, from);
  markChanged();
  if (item.tick) item.tick = null; // the tick was for the old times
  review.rows.find((row) => row.item === item).refill();
}

// The small AM/PM switch of one shift, with the reason for the choice.
function ownHalfSwitch(item) {
  const node = element("div", "", "half-row");
  const text = element("span", "", "hint");
  const day = item.shift.date ? formatShortDate(item.shift.date) : "no date";
  const buttons = halfButtons(`${day}, ${item.noAmPm?.text ?? ""}`, "half-switch", (half) => {
    chooseHalf(item, half, "user");
    updateReview();
  });
  node.append(text, buttons.node);
  const update = (reason) => {
    // The question card comes first, unless one answer may not fit all shifts.
    node.hidden = !item.noAmPm || (needsHalf(item) && !review.startsDiffer);
    const { half, from } = item.guess ?? {};
    buttons.show(half);
    if (from === "user") text.textContent = "Your choice";
    else if (from === "all") text.textContent = `You chose ${half.toUpperCase()}`;
    else text.textContent = item.guess ? reason : "AM or PM?";
  };
  return { node, update };
}

// ---------- Review cards ----------

const isFullDate = (date) => /^\d{4}-\d{2}-\d{2}$/.test(date);

// noAmPm is given if the message has no am or pm. Then its own times are shown
// until AM or PM is chosen.
function describeShift({ date, rosteredStart: start, rosteredEnd: end }, noAmPm = null) {
  const day = isFullDate(date) ? formatDate(date) : "No date";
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

function tickBox(onChange, ...content) {
  const label = element("label", "", "choice");
  const box = element("input");
  box.type = "checkbox";
  box.addEventListener("change", () => onChange(box.checked));
  label.append(box, ...content);
  return { label, box };
}

// A removed shift is never added. If it is saved, the user can delete it.
function removedRow(item) {
  const node = element("div", "", "card");
  const content = element("div");
  const half = ownHalfSwitch(item);
  node.append(content, half.node);
  const update = () => half.update(halfReason(item, data.workplaces));
  const row = { node, item, ticked: false, deleteId: null, update };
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
  const { label } = tickBox((ticked) => {
    row.deleteId = ticked ? saved.id : null;
    updateReview();
  }, element("strong", `Delete saved shift: ${describeShift(saved)}`));
  return [label, element("p", "The message says this shift was removed.")];
}

// One found shift: tick box, notes, a choice if the date is taken, and fields.
function foundRow(item) {
  const { shift } = item;
  const node = element("div", "", "card");
  const day = element("span", "", "soft");
  const times = element("strong", "", "found-time");
  const hours = element("strong", "", "amount");
  const when = element("span", "", "stack");
  when.append(day, times);
  const tick = tickBox((ticked) => {
    item.tick = ticked;
    updateReview();
  }, when, hours);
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
  const actionLabel = labelled("", action);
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
    actionLabel.firstChild.textContent = sameDay.some(({ date }) => date === shift.date)
      ? "You already have a shift on this date" : "You already have a shift at this time";
    item.action = "";
    action.replaceChildren(
      new Option("Choose", ""),
      ...sameDay.map((saved) =>
        new Option(`Replace ${timesWithDay(saved, shift.date)}`, saved.id)),
      new Option(sameDay.length > 1 ? "Keep all" : "Keep both", "add")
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
  const onTime = (field) => (event) => {
    shift[field] = event.target.value;
    if (shift.rosteredStart && shift.rosteredEnd) item.noAmPm = item.guess = null; // the user decided
    fillBreak();
    updateReview();
  };

  const start = timePicker("Start");
  const end = timePicker("Finish", "", start.select);
  start.select.addEventListener("input", onTime("rosteredStart"));
  end.select.addEventListener("input", onTime("rosteredEnd"));
  const pickers = element("div", "", "two");
  pickers.append(start.node, end.node);
  const details = element("details");
  details.append(
    element("summary", "Change date, time or break"),
    labelled("Date the shift starts", dateField),
    pickers,
    labelled("Unpaid break (minutes)", breakField)
  );
  const half = ownHalfSwitch(item);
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
    half.update(result.reason);
    fillActions(result.sameDay);
    row.replaced = result.replaced;
    row.isSaved = result.isSaved;
    row.ticked = result.canTick && (item.tick ?? result.isClean);
    tick.box.disabled = !result.canTick;
    tick.box.checked = row.ticked;

    const isValid = result.errors.length === 0;
    const { rosteredStart, rosteredEnd } = shift;
    const hasTimes = rosteredStart && rosteredEnd;
    day.textContent = isFullDate(shift.date)
      ? formatDay(shift.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })
      : "No date";
    times.textContent = hasTimes ? `${rosteredStart}-${rosteredEnd}` : item.noAmPm?.text ?? "No times";
    hours.textContent = isValid ? shortHours(countedMinutes(shift)) : "";
    const nextDay = hasTimes && endsNextDay(rosteredStart, rosteredEnd) ? ["Ends the next day"] : [];
    const breakText = !isValid ? [] : [
      breakFromMessage(item) !== null && !item.breakEdited
        ? `Unpaid break: ${shift.breakMinutes} min, from the hours in the message`
        : `Unpaid break: ${shift.breakMinutes} min`,
    ];
    const lines = [
      ...(result.isSaved ? ["You already have this shift"] : []), ...nextDay, ...breakText,
      ...result.notes.filter((note) => note !== result.reason), // it is next to the switch
    ].map((text) => element("li", text));
    // AM or PM comes first, so do not ask for the times here too.
    const errors = needsHalf(item) ? [] : result.errors;
    const problems = [...errors, ...result.warnings].map((text) => element("li", `Check: ${text}`, "error"));
    notes.replaceChildren(...lines, ...problems);
  };
  return row;
}

// The saved form of a ticked shift.
function shiftFromRow({ item, replaced }) {
  const shift = { ...replaced, ...item.shift, id: replaced?.id ?? newId() };
  shift.rate = rateForShift(shift, replaced, review.workplace, todayText());
  return shift;
}

// Only updates on a change, so screen readers do not repeat it.
function setText(id, text) {
  if (byId(id).textContent !== text) byId(id).textContent = text;
}

// Who is where: ticked and deleted are saved, unclear still needs AM or PM.
function sortRows() {
  const shifts = review.rows.filter(({ item }) => item.kind === "shift");
  return {
    ticked: shifts.filter((row) => row.ticked),
    deleted: review.rows.filter((row) => row.deleteId),
    unclear: review.rows.filter(({ item }) => needsHalf(item)),
    unsaved: review.rows.filter((row) =>
      needsHalf(row.item) || (row.item.kind === "shift" && !row.ticked && !row.isSaved)),
    possible: shifts.filter((row) => !row.isSaved),
  };
}

// Shows overlaps and the hour limit for all shifts as they would be saved. An
// overlap with a saved shift is left out if the user chose "Keep both".
function warnInReview() {
  const { ticked, deleted } = sortRows();
  const deletedIds = deleted.map((row) => row.deleteId);
  const added = ticked.map((row) => ({ row, shift: shiftFromRow(row) }));
  const kept = new Set(added.filter(({ row }) => row.item.action === "add").map(({ shift }) => shift.id));
  const isChosen = ({ first, second }) => samePlace(first, second) &&
    [[first, second], [second, first]].some(([one, other]) => kept.has(one.id) && data.shifts.includes(other));
  return showSaveWarning("review-warning", added.map(({ shift }) => shift)
    .reduce(addOrReplace, data.shifts.filter(({ id }) => !deletedIds.includes(id))), isChosen);
}

const unclearText = (count) => `${countShifts(count)} still ${count === 1 ? "needs" : "need"} AM or PM`;

function updateReview() {
  for (const row of review.rows) row.update();
  review.updateAskAll?.();
  const { ticked, deleted, unclear, possible } = sortRows();
  const total = addUp(ticked.map(shiftFromRow));
  const hasAnswer = ticked.length + deleted.length > 0;

  setText("review-unclear", unclear.length > 0 ? unclearText(unclear.length) : "");
  setText("review-hours", formatHours(total.minutes));
  setText("review-pay", formatMoney(total.cents / 100));
  byId("review-pay-row").hidden = ticked.length === 0;

  const isPart = unclear.some(({ item }) => item.kind === "shift");
  const save = isPart
    ? `Save ${ticked.length} of ${countShifts(possible.length)}`
    : `Save ${countShifts(ticked.length)}`;
  const hasWarning = warnInReview();
  byId("review-save").textContent = [
    (ticked.length > 0 || deleted.length === 0) && save,
    deleted.length > 0 && `${ticked.length > 0 ? "delete" : "Delete"} ${countShifts(deleted.length)}`,
  ].filter(Boolean).join(", ") + (hasWarning ? " anyway" : "");
  byId("review-save").disabled = !hasAnswer;
  // Nothing to save yet, so the question card is the only thing to do.
  byId("review-save").hidden = !hasAnswer && (unclear.length > 0 || review.rows.length === 0);
}

byId("review-add").addEventListener("click", () => {
  openShiftForm(null, openScreen, review.workplace.id);
});

const describeRow = ({ item }) =>
  describeShift(item.shift, item.noAmPm) + (item.kind === "removed" ? ", removed shift" : "");

reviewForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const { ticked, deleted, unclear, unsaved } = sortRows();
  if (ticked.length + deleted.length === 0) return;
  if (unclear.length > 0) {
    const action = ticked.length > 0 ? "Save" : "Delete";
    const count = countShifts(ticked.length || deleted.length);
    const confirmed = await ask({
      title: `${action} only ${count}?`,
      text: `${unclearText(unclear.length)}:\n${unclear.map(describeRow).join("\n")}`,
      yes: `${action} ${count}`,
      no: "Go back",
    });
    if (!confirmed) return;
  }

  const { workplace } = review;
  const deletedShifts = deleted.map((row) => findShift(row.deleteId));
  const saved = ticked.map(shiftFromRow);
  const result = {
    workplace, saved, deletedShifts,
    replacedCount: ticked.filter((row) => row.replaced).length,
    unsaved: unsaved.map((row) => describeRow(row) + (needsHalf(row.item) ? " (needs AM or PM)" : "")),
  };
  const shifts = saved.reduce(addOrReplace, data.shifts.filter((shift) => !deletedShifts.includes(shift)));
  saveFromForm(reviewForm, { ...data, shifts }, () => showDone(result));
});

// ---------- Done ----------

function showDone({ workplace, saved, deletedShifts, replacedCount, unsaved }) {
  const parts = [
    [saved.length - replacedCount, "added"], [replacedCount, "replaced"], [deletedShifts.length, "deleted"],
  ].filter(([count]) => count > 0).map(([count, word]) => `${countShifts(count)} ${word}`);
  byId("done-title").textContent = parts[0];
  byId("done-also").textContent = parts.slice(1).join(", ");
  byId("done-screen").style.setProperty("--place", colourHex(workplace));

  // The first week with a new shift. The other weeks are only named.
  const [first, ...others] = countByWeek(saved.length > 0 ? saved : deletedShifts);
  const { monday } = first;
  const shifts = data.shifts.filter(({ date }) => mondayOf(date) === monday)
    .sort((a, b) => startOf(a) - startOf(b));
  const total = addUp(shifts);
  byId("done-week").textContent =
    `Your week of ${formatWeek(monday)} now has ${countShifts(shifts.length)} and ${formatHours(total.minutes)}.`;
  byId("done-planned").hidden = !total.includesPlanned;
  renderWeek(byId("done-days"), byId("done-places"), { monday, shifts }, saved.map(({ id }) => id));
  const names = others.map((week) => `${countShifts(week.count)} in ${formatWeek(week.monday)}`);
  const verb = saved.length > 0 ? "saved" : "deleted";
  byId("done-other-weeks").textContent = names.length > 0 ? `Also ${verb}: ${names.join(", ")}.` : "";

  byId("done-unsaved").hidden = unsaved.length === 0;
  byId("done-unsaved-list").replaceChildren(...unsaved.map((text) => element("li", text)));
  replaceForms("done-screen");
}

byId("another-roster").addEventListener("click", () => openPasteForm(replaceScreen));
