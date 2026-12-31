// The Earnings screen. Uses the rules in earnings.js and the helpers in app.js.

const BAR_HEIGHT = 130; // pixels of the highest bar

// What is on the screen. It stays while the user is on another tab. end is the
// last bar, see lastBar.
const earningsNow = { view: "month", measure: "pay", day: todayText() };
for (const view of ["month", "week"]) {
  const key = PERIODS[view].of(todayText());
  earningsNow[view] = { key, end: key };
}

function openPeriod(key) {
  const shown = earningsNow[earningsNow.view];
  shown.end = lastBar(earningsNow.view, shown.end, key);
  shown.key = key;
  renderEarnings();
}

for (const view of ["month", "week"]) {
  byId(`earnings-${view}`).addEventListener("click", () => {
    earningsNow.view = view;
    renderEarnings();
  });
}
for (const measure of ["pay", "hours"]) {
  byId(`bars-${measure}`).addEventListener("click", () => {
    earningsNow.measure = measure;
    renderEarnings();
  });
}
for (const [id, step] of [["previous-period", -1], ["next-period", 1]]) {
  byId(id).addEventListener("click", () => {
    const { view } = earningsNow;
    openPeriod(PERIODS[view].move(earningsNow[view].key, step));
  });
}

const periodName = (view, key) => (view === "month" ? formatMonth(key) : formatWeek(key));
const splitText = (earned, planned, word) => `${earned} ${word}, ${planned} planned`;

// On a new day, a screen that showed the current period goes on to the new one.
function followToday() {
  const today = todayText();
  if (earningsNow.day === today) return;
  for (const view of ["month", "week"]) {
    const { of } = PERIODS[view];
    if (earningsNow[view].key === of(earningsNow.day)) earningsNow[view] = { key: of(today), end: of(today) };
  }
  earningsNow.day = today;
}

function renderEarnings() {
  followToday();
  const { view, measure } = earningsNow;
  const { key, end } = earningsNow[view];
  for (const name of ["month", "week"]) byId(`earnings-${name}`).setAttribute("aria-pressed", name === view);
  for (const name of ["pay", "hours"]) byId(`bars-${name}`).setAttribute("aria-pressed", name === measure);
  byId("previous-period").setAttribute("aria-label", `Previous ${view}`);
  byId("next-period").setAttribute("aria-label", `Next ${view}`);

  const shifts = shiftsInPeriod(view, key, data.shifts);
  const { minutes, cents, earned, planned } = earnings(shifts);
  byId("period-title").textContent = periodName(view, key);
  byId("period-pay").textContent = shortMoney(cents);
  byId("period-pay").classList.toggle("long", shortMoney(cents).length > 6); // smaller, so both fit on one line
  byId("period-hours").textContent = formatHours(minutes);
  byId("period-pay-split").textContent = shifts.length === 0
    ? `No shifts this ${view}`
    : splitText(shortMoney(earned.cents), shortMoney(planned.cents), "earned");
  byId("period-hours-split").textContent = shifts.length === 0
    ? "" : splitText(shortHours(earned.minutes), shortHours(planned.minutes), "worked");

  byId("period-overlap").hidden = !hasOverlap(shifts);

  const usual = compareWithUsual(view, key, data.shifts);
  byId("compare").hidden = !usual;
  if (usual) {
    byId("compare-text").textContent = compareText(view, usual);
    byId("compare-periods").textContent =
      `${comparedWith(view, usual.periods)}${usual.includesPlanned ? ". Includes planned shifts" : ""}`;
  }

  renderBars(view, key, end, measure);
  byId("averages").hidden = shifts.length === 0;
  byId("average-list").replaceChildren(...averages(shifts, data.workplaces).map(averageRow));
}

function renderBars(view, key, end, measure) {
  const field = measure === "pay" ? "cents" : "minutes";
  const bars = barPeriods(view, end).map((period) => (
    { period, total: earnings(shiftsInPeriod(view, period, data.shifts)) }
  ));
  const highest = Math.max(...bars.map(({ total }) => total[field]), 1);
  const list = byId("bars");
  const hadFocus = list.contains(document.activeElement);
  list.classList.toggle("weeks", view === "week");
  list.replaceChildren(...bars.map(({ period, total }) => {
    const button = element("button", "", "period-bar");
    button.type = "button";
    button.setAttribute("aria-pressed", period === key);
    button.setAttribute("aria-label", `${periodName(view, period)}: ${measure === "pay"
      ? `${shortMoney(total.cents)}, ${splitText(shortMoney(total.earned.cents), shortMoney(total.planned.cents), "earned")}`
      : `${formatHours(total.minutes)}, ${splitText(shortHours(total.earned.minutes), shortHours(total.planned.minutes), "worked")}`}`);
    const column = element("span", "", "column");
    for (const kind of ["planned", "earned"]) {
      if (total[kind][field] === 0) continue;
      const part = element("span", "", kind);
      part.style.height = `${Math.max(3, (total[kind][field] / highest) * BAR_HEIGHT)}px`;
      column.append(part);
    }
    button.append(
      element("span", measure === "pay" ? barMoney(total.cents) : `${oneDecimal(total.minutes / 60)} h`),
      column,
      element("span", formatDay(view === "month" ? `${period}-01` : period,
        view === "month" ? { month: "short" } : { day: "numeric", month: "short" }))
    );
    button.addEventListener("click", () => openPeriod(period));
    return button;
  }));
  if (hadFocus) list.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
}

function averageRow({ workplace, minutes, cents, perHour, rates }) {
  const row = element("li", "", "later-row");
  row.style.setProperty("--place", colourHex(workplace));
  const names = element("span", "", "stack");
  names.append(element("strong", workplace.name), element("span", rates, "hint"));
  const amounts = element("span", "", "stack amount");
  amounts.append(
    element("strong", perHour === null ? "No paid hours" : `${formatMoney(perHour / 100)} per hour`),
    element("span", `${shortMoney(cents)}, ${shortHours(minutes)}`, "hint")
  );
  row.append(element("span", "", "side-bar"), names, amounts);
  return row;
}
