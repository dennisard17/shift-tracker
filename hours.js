// Rules for hours, rates, pay, saved data and input checks.
// Nothing here touches the page, so tests.html can test it on its own.

const MINUTES_PER_DAY = 24 * 60;
const LONG_SHIFT_MINUTES = 12 * 60;

// ---------- Hours ----------

// "17:30" -> 1050
function toMinutes(time) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function isTime(text) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(text);
}

function endsNextDay(start, end) {
  return toMinutes(end) < toMinutes(start);
}

// Minutes from start to end, before the break.
// An end time earlier than the start time means the next day.
function shiftLength(start, end) {
  const length = toMinutes(end) - toMinutes(start);
  return length < 0 ? length + MINUTES_PER_DAY : length;
}

// Minutes that count for the shift, without the unpaid break.
// Old shifts may also have actual times saved. They are not counted.
function countedMinutes(shift) {
  return shiftLength(shift.rosteredStart, shift.rosteredEnd) - shift.breakMinutes;
}

function isLongShift(shift) {
  return shiftLength(shift.rosteredStart, shift.rosteredEnd) > LONG_SHIFT_MINUTES;
}

function formatHours(minutes) {
  const hours = Math.round((minutes / 60) * 100) / 100;
  return `${hours} ${hours === 1 ? "hour" : "hours"}`;
}

// "$165.00" -> "$165", but "$112.50" stays
const shortMoney = (cents) => formatMoney(cents / 100).replace(/\.00$/, "");

// 270 -> "4.5 h"
const shortHours = (minutes) => `${Math.round((minutes / 60) * 100) / 100} h`;
const countShifts = (count) => `${count} ${count === 1 ? "shift" : "shifts"}`;

// ---------- Time choices ----------

// All whole hours, so any hour is one choice away. Other times that must be
// possible, such as a saved 10:10, are added in the right place.
function timeChoices(...others) {
  const hours = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, "0")}:00`);
  return [...new Set([...hours, ...others.filter(Boolean)])].sort();
}

// The next (1) or previous (-1) quarter of an hour. "10:10" goes to "10:15" or
// "10:00", and "23:45" goes on to "00:00".
function stepTime(time, direction) {
  const quarters = toMinutes(time) / 15;
  const next = direction > 0 ? Math.floor(quarters) + 1 : Math.ceil(quarters) - 1;
  const minutes = (next * 15 + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return [Math.floor(minutes / 60), minutes % 60].map((n) => String(n).padStart(2, "0")).join(":");
}

// "17:30" -> "5:30 pm"
function clockText(time) {
  const [hour, minute] = time.split(":");
  return `${hour % 12 || 12}${minute === "00" ? "" : `:${minute}`} ${hour < 12 ? "am" : "pm"}`;
}

// ---------- Dates ----------

// Today in the user's own time zone, as "YYYY-MM-DD".
// Dates in this format sort and compare correctly as plain text.
function todayText(now = new Date()) {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

// A shift is planned until its end time has passed.
function isPlanned(shift, now = new Date()) {
  const end = new Date(`${shift.date}T${shift.rosteredEnd}`);
  if (endsNextDay(shift.rosteredStart, shift.rosteredEnd)) end.setDate(end.getDate() + 1);
  return end > now;
}

// "2027-01-20" and 3 -> "2027-01-23"
function addDays(date, days) {
  const result = new Date(`${date}T12:00`);
  result.setDate(result.getDate() + days);
  return todayText(result);
}

// The Monday of the week a date is in. Weeks run Monday to Sunday.
function mondayOf(date) {
  const day = new Date(`${date}T12:00`).getDay(); // Sunday is 0
  return addDays(date, day === 0 ? -6 : 1 - day);
}

function formatDay(date, options) {
  return new Date(`${date}T12:00`).toLocaleDateString("en-GB", options);
}

// "2027-01-18" -> "18 - 24 Jan 2027". Month and year show twice if they differ.
// With 14 days it shows 2 weeks.
function formatWeek(monday, days = 7) {
  const sunday = addDays(monday, days - 1);
  const start = { day: "numeric" };
  if (monday.slice(0, 7) !== sunday.slice(0, 7)) start.month = "short";
  if (monday.slice(0, 4) !== sunday.slice(0, 4)) start.year = "numeric";
  const end = { day: "numeric", month: "short", year: "numeric" };
  return `${formatDay(monday, start)} - ${formatDay(sunday, end)}`;
}

// "2027-01" -> "January 2027"
function formatMonth(month) {
  return formatDay(`${month}-01`, { month: "long", year: "numeric" });
}

// ---------- Weeks and months ----------

// Puts every shift in exactly one week: this week, an upcoming week or a past
// week. Past weeks are grouped by the month of their Monday.
function groupShifts(shifts, today) {
  const sorted = [...shifts].sort((a, b) =>
    `${a.date} ${a.rosteredStart}`.localeCompare(`${b.date} ${b.rosteredStart}`)
  );
  const weeks = new Map(); // Monday -> week, from oldest to newest
  for (const shift of sorted) {
    const monday = mondayOf(shift.date);
    if (!weeks.has(monday)) weeks.set(monday, { monday, shifts: [] });
    weeks.get(monday).shifts.push(shift);
  }

  const thisMonday = mondayOf(today);
  const all = [...weeks.values()];
  const months = new Map(); // "2027-01" -> month, from newest to oldest
  for (const week of all.filter(({ monday }) => monday < thisMonday).reverse()) {
    const month = week.monday.slice(0, 7);
    if (!months.has(month)) months.set(month, { month, weeks: [] });
    months.get(month).weeks.push(week);
  }
  return {
    thisWeek: weeks.get(thisMonday) ?? { monday: thisMonday, shifts: [] },
    upcoming: all.filter(({ monday }) => monday > thisMonday),
    past: [...months.values()],
  };
}

// ---------- Rates and pay ----------

const DAY_TYPES = ["weekday", "saturday", "sunday"];

// The day the shift starts decides the rate.
function dayType(date) {
  const day = new Date(`${date}T12:00`).getDay();
  if (day === 6) return "saturday";
  if (day === 0) return "sunday";
  return "weekday";
}

// An empty (null) Saturday or Sunday rate follows the weekday rate.
function rateFor(workplace, type) {
  return workplace[`${type}Rate`] ?? workplace.weekdayRate;
}

// The rate to save on a shift. A past shift keeps the rate it already has,
// unless its workplace or its day type changes.
function rateForShift(newShift, oldShift, workplace, today) {
  const type = dayType(newShift.date);
  const keepOldRate =
    oldShift &&
    newShift.date < today &&
    oldShift.workplaceId === newShift.workplaceId &&
    dayType(oldShift.date) === type;
  return keepOldRate ? oldShift.rate : rateFor(workplace, type);
}

// Lists the day types that get a different rate, for example
// [{ type: "weekday", from: 30, to: 32 }].
function findRateChanges(oldWorkplace, newWorkplace) {
  return DAY_TYPES
    .map((type) => ({ type, from: rateFor(oldWorkplace, type), to: rateFor(newWorkplace, type) }))
    .filter((change) => change.from !== change.to);
}

// Puts the new rates on this workplace's shifts. Only day types that changed
// are touched. Past shifts change only if includePast is true.
function applyRateChanges(shifts, workplaceId, changes, includePast, today) {
  return shifts.map((shift) => {
    if (shift.workplaceId !== workplaceId) return shift;
    if (shift.date < today && !includePast) return shift;
    const change = changes.find(({ type }) => type === dayType(shift.date));
    return change ? { ...shift, rate: change.to } : shift;
  });
}

// Estimated pay before tax, in whole cents. Counting in whole numbers avoids
// small decimal errors such as 0.1 + 0.2 = 0.30000000000000004.
function payCents(shift) {
  const rateUnits = Math.round(shift.rate * 10000); // rates have up to 4 decimals
  return Math.round((countedMinutes(shift) * rateUnits) / 6000);
}

function addUp(shifts, now = new Date()) {
  return {
    minutes: shifts.reduce((sum, shift) => sum + countedMinutes(shift), 0),
    cents: shifts.reduce((sum, shift) => sum + payCents(shift), 0),
    includesPlanned: shifts.some((shift) => isPlanned(shift, now)),
    includesOverlap: hasOverlap(shifts), // then some hours count twice
  };
}

function formatMoney(amount, maxDecimals = 2) {
  return "$" + amount.toLocaleString("en", {
    minimumFractionDigits: 2, maximumFractionDigits: maxDecimals,
  });
}

// ---------- Workplaces ----------

// The workplace with the newest shift comes first. Ids start with the time they
// were made, so they can be compared. Without shifts, its own id counts.
function recentWorkplaces(workplaces, shifts) {
  const newest = new Map(workplaces.map(({ id }) => [id, id]));
  for (const { id, workplaceId } of shifts) {
    if (id > newest.get(workplaceId)) newest.set(workplaceId, id);
  }
  return [...workplaces].sort((a, b) => (newest.get(a.id) < newest.get(b.id) ? 1 : -1));
}

// The id is saved with the workplace. Dark text is readable on all of them.
const COLOURS = [
  { id: "coral", name: "Coral", hex: "#FF9478" },
  { id: "amber", name: "Amber", hex: "#FFC15E" },
  { id: "lime", name: "Lime", hex: "#B9E36A" },
  { id: "aqua", name: "Aqua", hex: "#6ED3E8" },
  { id: "lilac", name: "Lilac", hex: "#C3B1FF" },
  { id: "pink", name: "Pink", hex: "#FFA3CC" },
];

// The colour the fewest workplaces use, for a new workplace.
function nextColour(workplaces) {
  const count = ({ id }) => workplaces.filter((workplace) => workplace.colour === id).length;
  return COLOURS.reduce((best, colour) => (count(colour) < count(best) ? colour : best)).id;
}

// Grey if the workplace or its colour is unknown.
function colourHex(workplace) {
  return COLOURS.find(({ id }) => id === workplace?.colour)?.hex ?? "#C6D0D7";
}

// ---------- Saved data ----------

// The app is called Rosterin now, but this name must stay: the shifts of every
// user are saved under it.
const STORAGE_KEY = "shift-tracker";
// Each old version has its own backup, for example "shift-tracker-backup-v1".
// A backup is never changed again.
const backupKey = (version) => `shift-tracker-backup-v${version}`;

const DATA_VERSION = 5;

// Each step changes data from one version to the next. Shifts stay the same.
const MIGRATIONS = {
  // Version 1 had no version number and one rate per workplace.
  // Version 2 has weekday, Saturday and Sunday rates.
  1: (workplace) => {
    if ("weekdayRate" in workplace) return workplace;
    const { rate, ...rest } = workplace;
    return { ...rest, weekdayRate: rate, saturdayRate: null, sundayRate: null };
  },
  // Version 3 has a usual break and a usual shift time for pasted rosters.
  2: (workplace) => ({ usualBreak: null, usualTime: null, ...workplace }),
  // Version 4 has a colour. The first six workplaces get different ones.
  3: (workplace, index) => ({ colour: COLOURS[index % COLOURS.length].id, ...workplace }),
  // Version 5 has a work hour limit, see migrateData. Workplaces stay the same.
  4: (workplace) => workplace,
};

const versionOf = (saved) => saved.version ?? 1;

// Returns the same data if it already has the newest version.
function migrateData(saved) {
  if (saved.version === DATA_VERSION) return saved;
  let { workplaces } = saved;
  for (let version = versionOf(saved); version < DATA_VERSION; version += 1) {
    workplaces = workplaces.map(MIGRATIONS[version]);
  }
  return { ...saved, version: DATA_VERSION, workplaces, limit: saved.limit ?? null };
}

// True if this app knows how to read the data.
function isReadable(saved) {
  return (
    Array.isArray(saved?.workplaces) &&
    Array.isArray(saved.shifts) &&
    (versionOf(saved) === DATA_VERSION || versionOf(saved) in MIGRATIONS)
  );
}

// ---------- Input checks ----------

// Both check functions return a list of { field, message }.
// An empty list means the input is fine.

function checkWorkplace(input, workplaces, editingId) {
  const errors = [];
  const add = (field, message) => errors.push({ field, message });
  const sameName = (workplace) =>
    workplace.id !== editingId && workplace.name.toLowerCase() === input.name.toLowerCase();

  if (!input.name) {
    add("name", "Enter a workplace name.");
  } else if (workplaces.some(sameName)) {
    add("name", "You already have a workplace with this name.");
  }

  const checkRate = (field, label) => {
    const rate = Number(input[field]);
    if (!Number.isFinite(rate) || rate <= 0) {
      add(field, `The ${label} rate must be a number above 0.`);
    } else if (Number(rate.toFixed(4)) !== rate) {
      add(field, `The ${label} rate can have up to 4 decimals.`);
    }
  };
  if (input.weekdayRate) checkRate("weekdayRate", "weekday");
  else add("weekdayRate", "Enter a weekday rate.");
  if (input.saturdayRate) checkRate("saturdayRate", "Saturday");
  if (input.sundayRate) checkRate("sundayRate", "Sunday");

  const usualBreak = Number(input.usualBreak || 0);
  if (!Number.isInteger(usualBreak) || usualBreak < 0) {
    add("usualBreak", "The usual break must be a whole number of minutes, 0 or more.");
  }
  return errors;
}

function checkShift(input, workplaces) {
  const errors = [];
  const add = (field, message) => errors.push({ field, message });

  if (!workplaces.some((workplace) => workplace.id === input.workplaceId)) {
    add("workplaceId", "Choose a workplace.");
  }

  if (!input.date) {
    add("date", "Enter a date.");
  } else if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
    add("date", "Enter a full, real date.");
  } else if (input.date < "2000-01-01" || input.date > "2099-12-31") {
    add("date", "Check the year. It must be between 2000 and 2099.");
  }

  const breakMinutes = Number(input.breakMinutes || 0);
  const breakIsValid = Number.isInteger(breakMinutes) && breakMinutes >= 0;
  if (!breakIsValid) {
    add("breakMinutes", "The break must be a whole number of minutes, 0 or more.");
  }

  const { rosteredStart: start, rosteredEnd: end } = input;
  if (!isTime(start)) add("rosteredStart", "Choose a start time.");
  if (!isTime(end)) add("rosteredEnd", "Choose an end time.");
  if (isTime(start) && isTime(end)) {
    if (start === end) {
      add("rosteredEnd", "The start and end times cannot be the same.");
    } else if (breakIsValid && breakMinutes >= shiftLength(start, end)) {
      add(
        "breakMinutes",
        `The break (${breakMinutes} min) must be shorter than the shift ` +
          `(${shiftLength(start, end)} min).`
      );
    }
  }
  return errors;
}
