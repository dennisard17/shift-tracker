// Rules for hours, rates and input checks.
// Nothing here touches the page, so tests.html can test it on its own.

const MINUTES_PER_DAY = 24 * 60;
const LONG_SHIFT_MINUTES = 12 * 60;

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

// Actual times if filled in, otherwise rostered times.
function timesToCount(shift) {
  if (shift.actualStart && shift.actualEnd) {
    return { start: shift.actualStart, end: shift.actualEnd, type: "actual" };
  }
  return { start: shift.rosteredStart, end: shift.rosteredEnd, type: "rostered" };
}

// Minutes that count for the shift, without the unpaid break.
function countedMinutes(shift) {
  const { start, end } = timesToCount(shift);
  return shiftLength(start, end) - shift.breakMinutes;
}

function formatHours(minutes) {
  const hours = Math.round((minutes / 60) * 100) / 100;
  return `${hours} ${hours === 1 ? "hour" : "hours"}`;
}

// Returns the longest time range over 12 hours, or null if there is none.
function findLongShift(shift) {
  const ranges = [{ start: shift.rosteredStart, end: shift.rosteredEnd }];
  if (shift.actualStart) {
    ranges.push({ start: shift.actualStart, end: shift.actualEnd });
  }
  const longest = ranges
    .map((range) => ({ ...range, minutes: shiftLength(range.start, range.end) }))
    .sort((a, b) => b.minutes - a.minutes)[0];
  return longest.minutes > LONG_SHIFT_MINUTES ? longest : null;
}

// Today in the user's own time zone, as "YYYY-MM-DD".
// Dates in this format sort and compare correctly as plain text.
function todayText(now = new Date()) {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

// The rate to save on a shift. A past shift keeps the rate it already has,
// unless it is moved to another workplace.
function rateForShift(newShift, oldShift, workplace, today) {
  const keepOldRate =
    oldShift && oldShift.workplaceId === newShift.workplaceId && newShift.date < today;
  return keepOldRate ? oldShift.rate : workplace.rate;
}

// Shifts dated today or later get the new rate. Past shifts stay the same.
function applyNewRate(shifts, workplaceId, newRate, today) {
  return shifts.map((shift) =>
    shift.workplaceId === workplaceId && shift.date >= today
      ? { ...shift, rate: newRate }
      : shift
  );
}

// Both check functions return a list of { field, message }.
// An empty list means the input is fine.

function checkWorkplace(input, workplaces, editingId) {
  const errors = [];
  const sameName = (workplace) =>
    workplace.id !== editingId && workplace.name.toLowerCase() === input.name.toLowerCase();

  if (!input.name) {
    errors.push({ field: "name", message: "Enter a workplace name." });
  } else if (workplaces.some(sameName)) {
    errors.push({ field: "name", message: "You already have a workplace with this name." });
  }

  const rate = Number(input.rate);
  if (!input.rate) {
    errors.push({ field: "rate", message: "Enter an hourly rate." });
  } else if (!Number.isFinite(rate) || rate <= 0) {
    errors.push({ field: "rate", message: "The hourly rate must be a number above 0." });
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

  const checkTimes = (label, startField, endField) => {
    const start = input[startField];
    const end = input[endField];
    if (!isTime(start)) add(startField, `Enter a full ${label} start time.`);
    if (!isTime(end)) add(endField, `Enter a full ${label} end time.`);
    if (!isTime(start) || !isTime(end)) return;

    if (start === end) {
      add(endField, `The ${label} start and end times cannot be the same.`);
    } else if (breakIsValid && breakMinutes >= shiftLength(start, end)) {
      add(
        "breakMinutes",
        `The break (${breakMinutes} min) must be shorter than the ${label} shift ` +
          `(${shiftLength(start, end)} min).`
      );
    }
  };

  checkTimes("rostered", "rosteredStart", "rosteredEnd");
  if (input.actualStart || input.actualEnd) {
    if (!input.actualStart || !input.actualEnd) {
      add(
        input.actualStart ? "actualEnd" : "actualStart",
        "Fill in both actual times, or leave both empty."
      );
    } else {
      checkTimes("actual", "actualStart", "actualEnd");
    }
  }
  return errors;
}
