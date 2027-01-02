// The home screen: next shift, this week and the rest of the week.
// Uses the rules in week.js and the helpers in app.js.

const HOUR_HEIGHT = 8; // pixels in the week view
const MIN_LABEL_HEIGHT = 18;

// A button for one shift. It opens the form, where it can also be deleted.
function shiftButton(shift, className) {
  const button = element("button", "", className);
  button.type = "button";
  button.dataset.key = `shift-${shift.id}`;
  button.style.setProperty("--place", colourHex(findWorkplace(shift.workplaceId)));
  button.addEventListener("click", () => openShiftForm(shift.id));
  return button;
}

const placeName = (shift) => findWorkplace(shift.workplaceId)?.name ?? "Unknown workplace";

// ---------- Who is signed in ----------

// False if config.local.js is missing, see start.js.
let canSignIn = isLocalAddress(location.hostname);

function isSignedIn() {
  try {
    return canSignIn && Boolean(JSON.parse(localStorage.getItem(LOGIN_KEY))?.user?.id);
  } catch {
    return false;
  }
}

// Reads only what is saved on the device, so the greeting is there from the start.
function renderGreeting() {
  const signedIn = isSignedIn();
  const name = signedIn ? data.profile?.name : undefined;
  byId("app-name").classList.toggle("greets", Boolean(name));
  byId("logo-rest").hidden = Boolean(name) && !isWide(); // the menu has room for it
  byId("home-title").hidden = Boolean(name);
  byId("greeting").hidden = !name;
  byId("greeting-name").textContent = name ?? "";

  const button = byId("open-settings");
  button.className = name ? "avatar" : "pill";
  button.textContent = name ? firstLetter(name) : "Settings";
  if (name) button.setAttribute("aria-label", `Settings, signed in as ${name}`);
  else button.removeAttribute("aria-label");

  // The same button in the menu of a wide screen
  const inMenu = byId("menu-settings");
  inMenu.querySelector("svg").toggleAttribute("hidden", Boolean(name));
  byId("menu-avatar").hidden = !name;
  byId("menu-avatar").textContent = name ? firstLetter(name) : "";
  if (name) inMenu.setAttribute("aria-label", button.getAttribute("aria-label"));
  else inMenu.removeAttribute("aria-label");

  byId("brand").hidden = !signedIn;
  if (signedIn && !byId("brand-logo")) addBrandLogo();
  document.documentElement.classList.remove("greeting-soon");
}

// The full name below home. Every copy of the logo needs its own mask id.
function addBrandLogo() {
  const copy = byId("logo").cloneNode(true);
  copy.id = "brand-logo";
  copy.querySelector("mask").id = "brand-cut";
  copy.querySelector("[mask]").setAttribute("mask", "url(#brand-cut)");
  const picture = element("span");
  picture.setAttribute("aria-hidden", "true");
  picture.append(copy, "osterin");
  byId("brand-name").append(picture);
}

// ---------- The home screen ----------

function renderHome({ thisWeek }) {
  renderGreeting();
  const { next, later } = homeShifts(data.shifts);
  byId("next-shift").replaceChildren(next ? nextCard(next) : noNextCard());

  byId("week-dates").textContent = formatWeek(thisWeek.monday);
  renderWeek(byId("week-days"), byId("week-places"), thisWeek);
  const total = addUp(thisWeek.shifts);
  byId("week-pay").textContent = shortMoney(total.cents);
  byId("week-hours").textContent = shortHours(total.minutes);
  const length = byId("week-pay").textContent.length + byId("week-hours").textContent.length;
  byId("week-totals").classList.toggle("long", length > 12); // smaller, so both fit on one line
  byId("week-hours-note").textContent = total.includesPlanned ? "Includes planned shifts" : "Total hours";
  byId("week-overlap").hidden = !total.includesOverlap;

  byId("later").hidden = data.shifts.length === 0;
  byId("later-list").replaceChildren(...later.map(laterRow));
  if (later.length === 0) byId("later-list").append(element("p", "No other shifts this week.", "hint"));
}

// With very large text the end goes to the next line.
function bigTime(start, end) {
  const time = element("span", "", "big-time");
  time.append(`${start}-`, element("wbr"), end);
  return time;
}

function nextCard(shift) {
  const { date, rosteredStart: start, rosteredEnd: end } = shift;
  const card = shiftButton(shift, "next-card");
  const top = element("span", "", "row");
  top.append(
    element("span", isRunning(shift) ? "Now" : `Next shift, ${relativeDay(date, todayText())}`),
    element("span", formatHours(countedMinutes(shift)), "amount")
  );
  const bottom = element("span", "", "row");
  bottom.append(element("span", placeName(shift), "place"), element("span", shortMoney(payCents(shift)), "amount"));
  card.append(top, bigTime(start, end), bottom);
  if (endsNextDay(start, end)) card.append(element("span", "Ends the next day"));
  return card;
}

function noNextCard() {
  const card = element("div", "", "card no-next");
  card.append(
    element("strong", "No upcoming shifts"),
    element("p", data.workplaces.length === 0
      ? "Add your first workplace, then add your shifts."
      : "Add shifts to see your next one here.")
  );
  return card;
}

// The columns are a picture of the week. Screen readers get one sentence a day.
// The shifts in newIds get an outline.
function renderWeek(list, places, { monday, shifts }, newIds = []) {
  const { from, to, days } = weekView(monday, shifts);
  list.replaceChildren(...days.map(({ date, blocks }) => {
    const day = element("li");
    const texts = blocks.map(({ shift }) =>
      `${placeName(shift)} ${formatTimes(shift.rosteredStart, shift.rosteredEnd)}` +
      (newIds.includes(shift.id) ? ", just saved" : ""));
    day.append(element("span",
      `${formatDay(date, { weekday: "long", day: "numeric", month: "long" })}: ${texts.join(", ") || "Free"}`,
      "only-read"));

    const label = element("span", "", "day-label");
    if (date === todayText()) label.classList.add("today");
    label.append(
      element("span", formatDay(date, { weekday: "short" })),
      element("span", String(Number(date.slice(8))), "day-number")
    );
    const column = element("span", "", "day-column");
    column.style.height = `${(to - from) * HOUR_HEIGHT + 8}px`;
    if (blocks.length === 0) column.append(element("span", "Free", "free"));
    column.append(...blocks.map((block) => weekBlock(block, from, newIds.includes(block.shift.id))));
    for (const node of [label, column]) node.setAttribute("aria-hidden", "true");
    day.append(label, column);
    return day;
  }));

  // The columns are too narrow for names, so the names are listed below.
  const ids = [...new Set(shifts.map((shift) => shift.workplaceId))];
  places.replaceChildren(...ids.map((id) => nameWithColour(findWorkplace(id), "li")));
}

function weekBlock({ shift, start, end, lane, lanes }, from, isNew) {
  const height = Math.max((end - start) * HOUR_HEIGHT - 1, 5);
  const showsTime = lanes === 1 && height >= MIN_LABEL_HEIGHT;
  const block = element("span", showsTime ? shift.rosteredStart : "", isNew ? "week-block new" : "week-block");
  block.style.setProperty("--place", colourHex(findWorkplace(shift.workplaceId)));
  block.style.top = `${(start - from) * HOUR_HEIGHT + 4}px`;
  block.style.height = `${height}px`;
  block.style.left = `calc(${(lane / lanes) * 100}% + 1px)`;
  block.style.width = `calc(${100 / lanes}% - 2px)`;
  return block;
}

function laterRow(shift) {
  const { date } = shift;
  const row = shiftButton(shift, "later-row");
  const tile = element("span", "", "date-tile");
  tile.append(
    element("span", formatDay(date, { weekday: "short" })),
    element("span", String(Number(date.slice(8))), "day-number")
  );
  row.append(tile, ...shiftDetails(shift));
  return row;
}

// Name and time on the left, pay and hours on the right.
function shiftDetails(shift) {
  const { rosteredStart: start, rosteredEnd: end } = shift;
  const middle = element("span", "", "stack");
  middle.append(
    element("strong", placeName(shift)),
    element("span", `${isRunning(shift) ? "Now, " : ""}${formatTimes(start, end)}`, "muted")
  );
  const amounts = element("span", "", "stack amount");
  amounts.append(
    element("strong", shortMoney(payCents(shift))),
    element("span", shortHours(countedMinutes(shift)), "muted")
  );
  return [middle, amounts];
}

const NOTE_TIME = 6000; // the note lies over the page, so it goes away by itself
let noteTimer;

// Says what was saved, because it may be in a week that is not on this screen.
function tellSaved(text, shifts = []) {
  if (topScreen() === "paste-screen") byId("paste-note").textContent = text;
  if (topScreen() === "settings-screen") byId("settings-note").textContent = text;
  if (!isTab(topScreen())) return;
  byId("tab-note").textContent = text;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => { byId("tab-note").textContent = ""; }, NOTE_TIME);
  if (topScreen() === "home-screen") {
    const monday = mondayOf(todayText());
    const isElsewhere = shifts.some(({ date }) => mondayOf(date) !== monday);
    if (isElsewhere) byId("tab-note").textContent += " To see it, open Calendar.";
  }
  if (isMonthOpen()) {
    const moved = shifts.find(({ date }) => date !== calendar.day);
    if (moved) {
      byId("tab-note").textContent = text.replace(/\.$/, ` on ${formatShortDate(moved.date).replace(",", "")}.`);
    }
  }
}

byId("open-settings").addEventListener("click", () => openFromMenu("settings-screen"));
byId("menu-settings").addEventListener("click", () => byId("open-settings").click());
byId("open-workplaces").addEventListener("click", () => openScreen("workplaces-screen"));

// The first time, the user adds a workplace and goes straight on to pasting.
function addShifts() {
  if (data.workplaces.length > 0) openPasteForm();
  else openWorkplaceForm(null, (id) => openPasteForm(replaceScreen, id));
}
byId("add-shifts").addEventListener("click", addShifts);
