// Rules for the optional work hour limit: the hours in every 2 weeks.
// Nothing here touches the page, so tests.html can test it on its own.
// Saved as null (never set up) or { isOn, hours, ranges: [{ from, to }] }.

const PERIOD_DAYS = 14;
const MAX_LIMIT_HOURS = PERIOD_DAYS * 24;

const isLimitOn = (limit) => Boolean(limit?.isOn);

// How much of these 2 weeks the limit dates cover: "all", "part" or "none".
// Without dates the limit always applies.
function coverage(start, ranges) {
  if (ranges.length === 0) return "all";
  const days = Array.from({ length: PERIOD_DAYS }, (_, i) => addDays(start, i));
  const covered = days.filter((day) => ranges.some(({ from, to }) => from <= day && day <= to));
  if (covered.length === 0) return "none";
  return covered.length === PERIOD_DAYS ? "all" : "part";
}

// All hours of the 2 weeks from this Monday, or null if the limit does not apply.
function limitPeriod(start, shifts, limit, now = new Date()) {
  const covered = coverage(start, limit.ranges);
  if (covered === "none") return null;
  const end = addDays(start, PERIOD_DAYS - 1);
  const { minutes, includesPlanned, includesOverlap } =
    addUp(shifts.filter(({ date }) => start <= date && date <= end), now);
  const maximum = Math.round(limit.hours * 60);
  return {
    start, minutes, maximum, isOver: minutes > maximum, isPart: covered === "part", includesPlanned, includesOverlap,
  };
}

// Every period with a shift. Periods start on every Monday, so they overlap and
// each shift is in two of them.
function limitPeriods(shifts, limit, now = new Date()) {
  const mondays = shifts.map(({ date }) => mondayOf(date));
  const starts = new Set([...mondays, ...mondays.map((monday) => addDays(monday, -7))]);
  return [...starts].sort().map((start) => limitPeriod(start, shifts, limit, now)).filter(Boolean);
}

// For home: the fullest period with this week in it (null outside the limit
// dates), and all periods over the limit that are not finished yet.
function homeLimit(shifts, limit, now = new Date()) {
  const monday = mondayOf(todayText(now));
  const before = addDays(monday, -7);
  const [first, second] = [before, monday].map((start) => limitPeriod(start, shifts, limit, now));
  return {
    current: first && (!second || first.minutes > second.minutes) ? first : second,
    over: limitPeriods(shifts, limit, now).filter(({ start, isOver }) => isOver && start >= before),
  };
}

// Where today is compared with the limit dates: all ended, or the next ones
// start later. null if today is inside the dates or there are none.
function limitDatesNote(ranges, today) {
  if (ranges.length === 0 || ranges.some(({ from, to }) => from <= today && today <= to)) return null;
  const later = ranges.map(({ from }) => from).filter((from) => from > today).sort();
  if (later.length > 0) return { kind: "later", date: later[0] };
  return { kind: "ended", date: ranges.map(({ to }) => to).sort().at(-1) };
}

// The periods that a change puts over the limit, or more over than before.
function newlyOver(oldShifts, newShifts, limit, now = new Date()) {
  if (!isLimitOn(limit)) return [];
  return limitPeriods(newShifts, limit, now).filter(({ start, minutes, isOver }) =>
    isOver && minutes > limitPeriod(start, oldShifts, limit, now).minutes);
}

// ---------- Text ----------

// "50 of 48 hours"
const limitTotal = ({ minutes, maximum }) => `${shortHours(minutes).replace(" h", "")} of ${formatHours(maximum)}`;

const limitDates = ({ start }) => formatWeek(start, PERIOD_DAYS);

// 135 -> "2 hours 15 minutes"
function exactTime(minutes) {
  const unit = (count, name) => (count === 0 ? [] : [`${count} ${name}${count === 1 ? "" : "s"}`]);
  return [...unit(Math.floor(minutes / 60), "hour"), ...unit(minutes % 60, "minute")].join(" ");
}

// ---------- Input checks ----------

// input: { isOn, hours, ranges: [{ from, to, fields: { from, to } }] }, all text.
// Returns a list of { field, message }.
function checkLimit({ isOn, hours, ranges }) {
  const errors = [];
  const add = (field, message) => errors.push({ field, message });
  const isFine = Number(hours) > 0 && Number(hours) <= MAX_LIMIT_HOURS;
  if (hours === "" ? isOn : !isFine) {
    add("hours", hours === ""
      ? "Enter the maximum hours per 2 weeks."
      : `Maximum hours must be more than 0 and at most ${MAX_LIMIT_HOURS}.`);
  }
  ranges.forEach(({ from, to, fields }, index) => {
    const name = ranges.length > 1 ? `Dates ${index + 1}: ` : "";
    const isDate = (date) => /^20\d\d-\d\d-\d\d$/.test(date);
    if (!isDate(from)) add(fields.from, `${name}Choose a start date, or remove these dates.`);
    if (!isDate(to)) add(fields.to, `${name}Choose an end date, or remove these dates.`);
    if (isDate(from) && isDate(to) && to < from) add(fields.to, `${name}The end date is before the start date.`);
  });
  return errors;
}
