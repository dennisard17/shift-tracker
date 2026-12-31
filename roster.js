// Reads shifts from a pasted roster message.
// No AI: it looks for dates, times and a few known words, in the order they
// appear. Line breaks are not needed, because phones may copy text without them.
// Nothing here touches the page or saves anything. Needs hours.js.

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

// ---------- Step 1: find the known pieces ----------

const WEEKDAY = "\\b(?<weekday>mon|tues?|wed(?:nes|s)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?\\b";
const MONTH =
  "(?<month>jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|" +
  "sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?";
const DAY = "\\b(?<day>\\d{1,2})(?:st|nd|rd|th)?";
const YEAR = "(?:,?\\s+(?<year>20\\d{2})\\b(?!:|\\s*-\\s*\\d{3,4}\\b))?";
const MAYBE_WEEKDAY = `(?:${WEEKDAY}[\\s,.*]*)?`;
const TO = "\\s*(?:-|to|until|till)\\s*";
const time = (n) =>
  `(?<h${n}>\\d{1,2})(?:[:.](?<m${n}>\\d{2}))?(?<ap${n}>\\s*[ap]\\.?m\\b\\.?|[ap]\\b)?`;
const time24 = (n) => `(?<h${n}>[01]\\d|2[0-3])(?<m${n}>[0-5]\\d)`;
const CANCELLED = "(?:removed|cancell?ed|deleted|withdrawn)";

// "Roster as of 3:23 AM, 25 Dec" says when the message was made. It is ignored.
const ONE_TIME = "\\d{1,2}(?:[:.]\\d{2}){1,2}(?:\\s*[ap]\\.?m\\b\\.?)?|\\d{1,2}\\s*[ap]\\.?m\\b\\.?";
const ONE_DATE = [
  `${MAYBE_WEEKDAY}${DAY}\\s+${MONTH}${YEAR}`,
  `${MAYBE_WEEKDAY}${MONTH}\\s+${DAY}\\b${YEAR}`,
  `${MAYBE_WEEKDAY}\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?`,
].join("|").replace(/\(\?<\w+>/g, "(?:"); // without names, because names must be unique
const NOT_A_SHIFT = `(?!\\d|\\s*(?:-|to)\\s*\\d|[\\s,]*\\d{1,2}(?:[:.]\\d{2})?\\s*(?:[ap]\\.?m)?${TO}\\d)`;
const AS_OF =
  `\\bas\\s+(?:of|at)[\\s:]+(?:(?:${ONE_TIME})(?:[\\s,]+(?:on\\s+)?(?:${ONE_DATE}))?|` +
  `(?:${ONE_DATE})(?:[\\s,]+(?:at\\s+)?(?:${ONE_TIME}))?)${NOT_A_SHIFT}`;

// Earlier rows win, so "Removed shifts" is not also read as "removed".
const PIECES = [
  ["asOf", AS_OF],
  ["removed", `\\b${CANCELLED}(?:\\s+from)?(?:\\s+(?:your|the|all|this|these))?(?:\\s+following)?\\s+shifts?\\b`],
  ["removed", `\\bshifts?\\s+(?:(?:has|have)\\s+been\\s+|was\\s+|were\\s+|is\\s+|are\\s+)?${CANCELLED}\\b`],
  ["open", "\\b(?:open|available|unfilled|unassigned|vacant)\\s+shifts?\\b"],
  ["open", "\\bshifts?\\s+(?:(?:is|are)\\s+)?(?:now\\s+)?(?:open|available)\\b"],
  ["open", "\\bare\\s+you\\s+(?:free|available)\\b|\\b(?:can|could)\\s+(?:you|anyone|someone)\\s+(?:work|cover)\\b"],
  ["yours", "\\broster\\s+for\\b|\\byour\\s+roster\\b"],
  ["yours", "\\byour\\s+(?:(?:new|next|upcoming|confirmed|rostered)\\s+)?shifts\\b"],
  ["yours", "\\byou\\s+have\\s+(?:(?!open|available|removed|cancel)\\w+\\s+){0,4}?shifts?\\b"],
  ["extended", "\\bhours?\\s+(?:possibly|may|might|could)\\s+(?:be\\s+)?extended\\b"],
  ["date", `${MAYBE_WEEKDAY}${DAY}(?:\\s+of)?[\\s-]*${MONTH}${YEAR}`],
  ["date", `${MAYBE_WEEKDAY}\\b${MONTH}\\s+${DAY}\\b(?!\\s*(?:[:.]\\d|[ap]\\.?m|-\\s*\\d))${YEAR}`],
  ["date", `${MAYBE_WEEKDAY}\\b(?<day>\\d{1,2})(?<mark>[/.-])(?<monthNumber>\\d{1,2})(?:\\k<mark>(?<year>\\d{4}|\\d{2}))?(?![\\d/])`],
  ["times", `${time(1)}${TO}${time(2)}(?!\\d|[:./]\\d)`],
  ["times", `\\b${time24(1)}(?:\\s*h(?:rs)?)?${TO}${time24(2)}\\b`],
  ["hours", "\\b(?<hours>\\d{1,2}(?:\\.\\d{1,2})?)\\s*(?:hrs?|hours?)\\b"],
  ["weekday", WEEKDAY],
  ["oneTime", "\\b\\d{1,2}(?:[:.]\\d{2})?\\s*[ap]\\.?m\\b|\\b\\d{1,2}:\\d{2}\\b"],
  ["cancelled", `\\b${CANCELLED}\\b|\\bno\\s+longer\\s+(?:needed|required|rostered)\\b`],
].map(([type, pattern]) => [type, new RegExp(pattern, "gi")]);

function cleanText(text) {
  return text
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, "") // invisible characters
    .replace(/[\t\u00a0\u2000-\u200a\u202f]/g, " ") // unusual spaces
    .replace(/[\u2010-\u2015\u2212]/g, "-"); // long dashes
}

// Some matches look right but are part of something else.
function isFalseMatch(type, match, text) {
  const before = text.slice(0, match.index);
  if (type === "date" || type === "times") {
    // "11-17 Jan" and "11 Jan 2027-17 Jan" are fine. They are read as a range later.
    const isRangeEnd = type === "date" && /(^|[^\d:.])(\d{1,2}|20\d{2})-$/.test(before);
    if (/[\d:./$]$|\d-$/.test(before) && !isRangeEnd) return true;
  }
  // "5.30" and "5-9" are times. With these marks a date needs a full year.
  const { mark, year } = match.groups ?? {};
  if (mark && mark !== "/" && year?.length !== 4) return true;
  // "Your shifts are now available" is about the user's own shifts.
  return type === "open" && /^shift/i.test(match[0]) && /\byour\s+(\w+\s+)?$/i.test(before);
}

function findPieces(text) {
  const pieces = [];
  let rest = text; // found pieces are blanked out, so nothing is read twice
  for (const [type, pattern] of PIECES) {
    for (const match of [...rest.matchAll(pattern)]) {
      if (isFalseMatch(type, match, text)) continue;
      const start = match.index;
      const end = start + match[0].length;
      pieces.push({ type, start, end, text: match[0].trim(), ...match.groups });
      rest = rest.slice(0, start) + "\0".repeat(end - start) + rest.slice(end);
    }
  }
  pieces.sort((a, b) => a.start - b.start);
  return markDateRanges(pieces, text);
}

// "Mon 11 Jan - Sun 17 Jan" and "11 - 17 Jan" are ranges, not shifts.
// The first piece gets the type "range". The rest of the range is removed.
function markDateRanges(pieces, text) {
  const dates = pieces.filter(({ type }) => type === "date");
  const used = new Set();
  dates.forEach((date, i) => {
    if (used.has(date)) return;
    const before = text.slice(0, date.start);
    const next = dates[i + 1];
    const between = next ? text.slice(date.end, next.start) : "";
    const isPair =
      /^\s*(-|to|until|till)\s*$/i.test(between) ||
      (/^\s*(and|&)\s*$/i.test(between) && /\bbetween\s*$/i.test(before));
    const firstDay = before.match(/(?:^|[^\d:./])(\d{1,2})(?:st|nd|rd|th)?\s*(?:-|to)\s*$/i);
    if (isPair) {
      Object.assign(date, { type: "range", from: { ...date }, to: next });
      date.end = next.end;
      used.add(next);
    } else if (firstDay) {
      const from = { ...date, day: firstDay[1] };
      Object.assign(date, { type: "range", from, to: { ...date }, text: `${firstDay[1]}-${date.text}` });
    }
  });
  return pieces.filter((piece) => !used.has(piece));
}

// ---------- Step 2: understand dates and times ----------

// Returns "2027-01-15", or null if it is not a real date.
function makeDate(year, month, day) {
  const text = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const date = new Date(`${text}T12:00`);
  return !Number.isNaN(date.getTime()) && todayText(date) === text ? text : null;
}

function daysBetween(a, b) {
  return Math.round((new Date(`${b}T12:00`) - new Date(`${a}T12:00`)) / (MINUTES_PER_DAY * 60000));
}

// Without a year, use the date closest to `near`. With afterNear or beforeNear
// it must also be on that side of it.
function readDate(piece, near, { afterNear = false, beforeNear = false } = {}) {
  const month = piece.monthNumber
    ? Number(piece.monthNumber)
    : MONTHS.indexOf(piece.month.slice(0, 3).toLowerCase()) + 1;
  if (piece.year) return makeDate(Number(piece.year.padStart(4, "20")), month, piece.day);

  const nearYear = Number(near.slice(0, 4));
  return [nearYear - 1, nearYear, nearYear + 1]
    .map((year) => makeDate(year, month, piece.day))
    .filter((date) => date && !(afterNear && date < near) && !(beforeNear && date > near))
    .sort((a, b) => Math.abs(daysBetween(near, a)) - Math.abs(daysBetween(near, b)))[0] ?? null;
}

// Returns { start, end }, or null if it is not a real range. The years fit
// together, so "31 Dec-2 Jan" goes from one year to the next.
function readRange({ from, to }, today) {
  let start;
  let end;
  if (from.start === to.start || (to.year && !from.year)) { // "15-16 Jan" or "28 Dec - 3 Jan 2027"
    end = readDate(to, today);
    start = end && readDate(from, end, { beforeNear: from.start !== to.start });
  } else {
    start = readDate(from, today);
    end = start && readDate(to, start, { afterNear: true });
  }
  return start && end && start <= end ? { start, end } : null;
}

// All dates in the range that fall on this weekday (0 is Sunday).
function datesInRange({ start, end }, day) {
  const dates = [];
  const first = (day - new Date(`${start}T12:00`).getDay() + 7) % 7;
  for (let date = addDays(start, first); date <= end; date = addDays(date, 7)) dates.push(date);
  return dates;
}

const toTime = (minutes) => {
  const inDay = minutes % MINUTES_PER_DAY;
  return `${String(Math.floor(inDay / 60)).padStart(2, "0")}:${String(inDay % 60).padStart(2, "0")}`;
};

// Returns { start, end }, or null if the times are not real. If am/pm is
// missing, it returns { unclear: true, hour, text }, unless half is "am" or "pm":
// then the start is read that way. The end is the first matching time after it.
function readTimes(piece, half) {
  const read = (n) => ({
    hour: Number(piece[`h${n}`]),
    minute: Number(piece[`m${n}`] ?? 0),
    half: piece[`ap${n}`]?.trim()[0].toLowerCase(), // "a", "p" or undefined
  });
  const first = read(1);
  const last = read(2);
  for (const { hour, minute, half } of [first, last]) {
    if (minute > 59 || hour > 23 || (half && (hour < 1 || hour > 12))) return null;
  }

  const HALF_DAY = 12 * 60;
  const isExact = ({ hour, half }) => half || hour === 0 || hour > 12;
  const exact = ({ hour, minute, half }) =>
    (half ? (hour % 12) + (half === "p" ? 12 : 0) : hour) * 60 + minute;
  // The two possible times are 12 hours apart, so only one is close enough.
  const firstAfter = (time, start) =>
    [exact(time), exact(time) + HALF_DAY].map((t) => t % MINUTES_PER_DAY)
      .find((t) => (t - start + MINUTES_PER_DAY) % MINUTES_PER_DAY <= HALF_DAY && t !== start);

  // 24-hour clock, such as 17:00-22:00, 9:00-17:00 or 0600-1400
  const isFourDigits = /^\d{4}/.test(piece.text);
  if (isFourDigits || (!first.half && !last.half && (isExact(first) || isExact(last)))) {
    return { start: toTime(exact(first)), end: toTime(exact(last)) };
  }

  if (!isExact(first) && !isExact(last)) {
    if (!half) {
      const show = ({ hour, minute }) => `${hour}:${String(minute).padStart(2, "0")}`;
      return { unclear: true, hour: first.hour, startText: show(first), text: `${show(first)}-${show(last)}` };
    }
    first.half = half[0];
  }

  let start;
  if (isExact(first)) {
    start = exact(first);
  } else { // "5-10pm": the start within 12 hours before the end
    const end = exact(last);
    start = [exact(first) % HALF_DAY, (exact(first) % HALF_DAY) + HALF_DAY]
      .find((t) => t !== end && (end - t + MINUTES_PER_DAY) % MINUTES_PER_DAY <= HALF_DAY);
  }
  const end = isExact(last) ? exact(last) : firstAfter(last, start);
  if (start === undefined || end === undefined) return null;
  return { start: toTime(start), end: toTime(end) };
}

// Learns AM or PM for a start hour, such as 6, from the saved shifts at the same
// workplace. Returns { half, from }, or null if the app has no idea.
// from is "hour" (same start hour), "shifts" (other shifts) or "usual".
function learnHalf(hour, savedShifts, usualTime) {
  const halfOf = (shift) => (shift.rosteredStart < "12:00" ? "am" : "pm");
  const clockHour = (shift) => Math.floor(toMinutes(shift.rosteredStart) / 60) % 12;
  const when = (shift) => `${shift.date} ${shift.rosteredStart}`;

  const latest = savedShifts
    .filter((shift) => clockHour(shift) === hour % 12)
    .sort((a, b) => (when(a) < when(b) ? 1 : -1))
    .slice(0, 5);
  if (latest.length > 0) {
    const pm = latest.filter((shift) => halfOf(shift) === "pm").length;
    const am = latest.length - pm;
    return { half: am === pm ? halfOf(latest[0]) : pm > am ? "pm" : "am", from: "hour" };
  }

  const isOneToNine = (number) => number >= 1 && number <= 9;
  if (isOneToNine(hour)) {
    const halves = new Set(savedShifts.filter((shift) => isOneToNine(clockHour(shift))).map(halfOf));
    if (halves.size === 1) return { half: [...halves][0], from: "shifts" };
    if (halves.size === 2) return null; // they differ, so ask
  }

  if (usualTime === "evening" && hour < 12) return { half: "pm", from: "usual" };
  if (usualTime === "day") return { half: hour < 5 || hour === 12 ? "pm" : "am", from: "usual" };
  return null;
}

// ---------- Step 3: put the pieces together ----------

// Returns { found, unread }.
// found: [{ kind: "shift" | "open" | "removed", shift, weekday, minutes,
//           notes, warnings, text }]
//   Date, start and end are inside item.shift. They are "" if they are unclear.
//   minutes are the hours in the message.
//   noAmPm is { piece, hour, startText, text } if the times have no am or pm.
//   guess is { half, from } if they were read as "am" or "pm", see learnHalf.
// savedShifts are the saved shifts at the same workplace.
// unread: [{ text, reason }], so nothing is dropped silently.
function parseRoster(rawText, today, usualTime = null, savedShifts = []) {
  const text = cleanText(rawText);
  const found = [];
  const unread = [];
  let kind = "shift";
  let section = 0;
  let date = null; // { value, piece, used, warning }
  let range = null; // { start, end, text } for lines with only a weekday
  let weekday = null;
  let timeWithoutDate = false;
  let previous = null;

  const endDate = () => {
    if (date && !date.used) unread.push({ text: date.piece.text, reason: "No time found for this date." });
    date = null;
    weekday = null;
  };
  const startSection = (newKind) => {
    kind = newKind;
    section += 1;
    timeWithoutDate = false;
  };
  const sameLine = (item, piece) => !text.slice(item.end, piece.start).includes("\n");

  for (const piece of findPieces(text)) {
    if (piece.type === "asOf") continue;
    const last = found.at(-1)?.section === section ? found.at(-1) : null;
    const gap = previous ? text.slice(previous.end, piece.start) : "";

    if (piece.type === "yours") {
      endDate();
      range = null;
      startSection("shift");
    } else if (piece.type === "open" || piece.type === "removed") {
      // "Fri 15 Jan 5pm-10pm (open shift)" is about the shift before it.
      const isAboutLast = last && previous.type === "times" && !/shifts/i.test(piece.text) && /^[ (,:-]*$/.test(gap);
      if (isAboutLast) last.kind = piece.type;
      else startSection(piece.type);
    } else if (piece.type === "cancelled") {
      const isTitle = text[piece.end] === ":";
      if (!last || isTitle) {
        startSection("removed");
      } else if (sameLine(last, piece)) {
        last.kind = "removed";
        for (const item of found) {
          if (item !== last && item.section === section && sameLine(item, piece)) {
            item.warnings.push("The message also mentions a cancelled shift here.");
          }
        }
      } else {
        // On its own line it can be about the shift above or the shifts below.
        last.warnings.push(`The message says "${piece.text}" after this shift.`);
        startSection("removed");
      }
    } else if (piece.type === "range") {
      endDate();
      range = readRange(piece, today);
      if (!range) unread.push({ text: piece.text, reason: "This date range could not be read." });
    } else if (piece.type === "date") {
      endDate();
      const value = readDate(piece, today);
      if (value) {
        date = { value, piece, used: false };
        weekday = piece.weekday ?? null;
      } else {
        unread.push({ text: piece.text, reason: "This is not a real date (read as day/month)." });
      }
    } else if (piece.type === "weekday") {
      if (range && (!date || date.used)) {
        endDate();
        date = { ...findInRange(range, weekdayNumber(piece.weekday)), piece, used: false };
      }
      weekday = piece.weekday;
    } else if (piece.type === "extended") {
      last?.notes.push("Hours possibly extended");
    } else if (piece.type === "hours") {
      // "5pm - 10pm 5.0 hrs", but not "Total 20 hrs"
      if (last && previous.type === "times" && gap.length <= 40 && !/total/i.test(gap)) {
        last.minutes = Math.round(Number(piece.hours) * 60);
      }
    } else if (piece.type === "oneTime") {
      unread.push({ text: piece.text, reason: "Only one time found, not a start and an end." });
    } else if (piece.type === "times") {
      // "5-10" is only a time right after a day or another time.
      const isPlain = !/[:.apm]/i.test(piece.text);
      const isAfterDay = ["date", "weekday", "times"].includes(previous?.type) && /^[\s,:;()*&-]*$/.test(gap);
      if (isPlain && !isAfterDay) continue;

      const times = readTimes(piece);
      if (!times) {
        unread.push({ text: piece.text, reason: "These times could not be read." });
        if (date) date.used = true;
      } else if (!date) {
        unread.push({ text: piece.text, reason: "No date found for these times." });
        timeWithoutDate = true;
      } else {
        date.used = true;
        const item = {
          kind, section, end: piece.end,
          shift: { date: date.value, rosteredStart: times.start ?? "", rosteredEnd: times.end ?? "" },
          weekday: weekday && weekdayNumber(weekday),
          minutes: null, notes: [], warnings: date.warning ? [date.warning] : [],
          noAmPm: times.unclear ? { ...times, piece } : null,
          guess: null,
          text: `${date.piece.text}, ${piece.text}`,
        };
        if (date.piece.monthNumber) {
          item.notes.push(`Read as ${formatDay(date.value, { day: "numeric", month: "long" })}`);
        }
        if (timeWithoutDate) item.warnings.push("A time before this one has no date. Check that this date and time belong together.");
        const learned = item.noAmPm && learnHalf(times.hour, savedShifts, usualTime);
        if (learned) setHalf(item, learned.half, learned.from);
        found.push(item);
      }
    }
    previous = piece;
  }
  endDate();
  return { found: tidyFound(found), unread };
}

const weekdayNumber = (name) => WEEKDAYS.indexOf(name.slice(0, 3).toLowerCase());
const weekdayName = (day) => formatDay(addDays("2027-01-03", day), { weekday: "long" }); // a Sunday

// Finds the date of a weekday in a range. If there is not exactly one, the
// date stays empty, so the user chooses it.
function findInRange(range, day) {
  const dates = datesInRange(range, day);
  if (dates.length === 1) return { value: dates[0] };
  const text = (date) => formatDay(date, { day: "numeric", month: "short" });
  const where = `${text(range.start)} - ${text(range.end)}`;
  return {
    value: "",
    warning: dates.length === 0
      ? `${weekdayName(day)} is not in ${where}. Choose the date.`
      : `${weekdayName(day)} is in ${where} more than once. Choose the date.`,
  };
}

// Reads the start of an item without am/pm as "am" or "pm".
// from is "user" (this shift), "all" (one tap for all shifts), or see learnHalf.
function setHalf(item, half, from) {
  const { start, end } = readTimes(item.noAmPm.piece, half);
  item.shift.rosteredStart = start;
  item.shift.rosteredEnd = end;
  item.guess = { half, from };
}

// Unclear dates or times are never the same, because we do not know them.
const sameTimes = (a, b) =>
  Boolean(a.date && a.rosteredStart) &&
  a.date === b.date && a.rosteredStart === b.rosteredStart && a.rosteredEnd === b.rosteredEnd;

// Shows a shift once if the paste has it twice.
function tidyFound(found) {
  const result = [];
  const isTwin = (a, b) =>
    a.kind === b.kind &&
    (sameTimes(a.shift, b.shift) ||
      // Both without am/pm, but the text is the same.
      Boolean(a.shift.date && a.shift.date === b.shift.date && a.noAmPm && a.noAmPm.text === b.noAmPm?.text));
  for (const item of found) {
    const twin = result.find((other) => isTwin(other, item));
    if (!twin) {
      result.push(item);
      continue;
    }
    for (const field of ["notes", "warnings"]) {
      twin[field] = [...new Set([...twin[field], ...item[field]])];
    }
    twin.minutes ??= item.minutes;
    if (!item.noAmPm) twin.noAmPm = twin.guess = null; // one message with am/pm is enough
  }
  return result;
}

// The question for the shifts without am/pm. If they start at different times,
// one answer may not fit all of them.
function askHalfText(items) {
  const starts = [...new Set(items.map(({ noAmPm }) => noAmPm.startText))];
  return starts.length === 1
    ? `Does ${starts[0]} mean AM or PM?`
    : "Do these shifts start in the AM or PM?";
}

// Why a shift without am/pm is AM or PM. "" if the user chose it.
function halfReason({ noAmPm, guess, shift }, workplaces) {
  if (noAmPm && !guess) return "No am or pm in the message. Choose AM or PM.";
  if (guess?.from === "hour" || guess?.from === "shifts") {
    return `${guess.half.toUpperCase()}, like your other shifts here`;
  }
  if (guess?.from === "usual") {
    const { usualTime } = workplaces.find(({ id }) => id === shift.workplaceId);
    return `No am or pm in the message. Read as ${usualTime}.`;
  }
  return "";
}

// ---------- Step 4: check a found shift for the review ----------

// The break from the hours in the message, or null if the message does not
// give hours or the difference is not a normal break.
function breakFromMessage(item) {
  const { rosteredStart: start, rosteredEnd: end } = item.shift;
  if (item.minutes === null || !start || !end) return null;
  const difference = shiftLength(start, end) - item.minutes;
  return difference >= 0 && difference <= 60 ? difference : null;
}

// Compares one item with the saved shifts and with all items in the paste.
// item.shift is a full shift here, with workplaceId and breakMinutes.
// item.action is "add", the id of the saved shift to replace, or "".
function checkFound(item, items, savedShifts, workplaces) {
  const { shift } = item;
  const errors = checkShift(shift, workplaces).map((error) => error.message);
  const hasTimes = shift.rosteredStart && shift.rosteredEnd;
  const isAtSameTime = (a, b) =>
    [a, b].every(({ date, rosteredStart, rosteredEnd }) =>
      /^\d{4}-\d{2}-\d{2}$/.test(date) && rosteredStart && rosteredEnd) && overlapMinutes(a, b) > 0;
  // Saved shifts it may replace: on the same date, or at the same time.
  const mayReplace = (saved, other) => saved.workplaceId === other.workplaceId &&
    (saved.date === other.date || isAtSameTime(saved, other));
  const sameDay = savedShifts.filter((saved) => mayReplace(saved, shift));
  const isSaved = sameDay.some((saved) => sameTimes(saved, shift));
  const reason = halfReason(item, workplaces);
  const notes = [...item.notes, ...(reason ? [reason] : [])];
  const warnings = [...item.warnings];
  let accepted = 0; // warnings to show without removing the tick
  if (items.some((other) => other.kind === "removed" && sameTimes(other.shift, shift))) {
    warnings.push("The paste also lists this shift as removed.");
  }

  if (item.weekday !== null && shift.date && !errors.includes("Enter a full, real date.")) {
    const real = new Date(`${shift.date}T12:00`).getDay();
    if (real !== item.weekday) {
      const date = formatDay(shift.date, { day: "numeric", month: "short", year: "numeric" });
      warnings.push(`${date} is a ${weekdayName(real)}, but the message says ${weekdayName(item.weekday)}.`);
    }
  }
  if (item.guess) {
    const { half, from } = item.guess;
    const { rosteredStart: start, rosteredEnd: end } = shift;
    const endsAfterMidnight = endsNextDay(start, end) && end !== "00:00";
    const isSure = from === "hour" || from === "user";
    if (half === "pm" && !isSure && (start >= "22:00" || endsAfterMidnight)) {
      warnings.push(`This is very late for a ${from === "all" ? "shift" : "guess"}. Check if it is am or pm.`);
      if (from === "all") accepted += 1; // the user tapped PM, so it stays ticked
    }
  }
  if (hasTimes) {
    const length = shiftLength(shift.rosteredStart, shift.rosteredEnd);
    if (length > LONG_SHIFT_MINUTES) warnings.push(`This shift is ${formatHours(length)}. Is that right?`);
    if (item.minutes !== null && breakFromMessage(item) === null && !item.breakEdited) {
      warnings.push(`The message says ${formatHours(item.minutes)}, but these times are ${formatHours(length)}.`);
    }
    if (items.some((other) => other !== item && other.kind === "shift" && isAtSameTime(other.shift, shift))) warnings.push("Another shift in this paste is at the same time.");
  }

  const replaced = isSaved ? undefined : sameDay.find((saved) => saved.id === item.action);
  const earlier = items.slice(0, items.indexOf(item));
  if (replaced && earlier.some((other) => other.action === item.action && mayReplace(replaced, other.shift))) {
    errors.push("Another shift in this paste already replaces that saved shift.");
  }
  if (earlier.some((other) => other.kind === "shift" && sameTimes(other.shift, shift))) {
    errors.push("This shift is in the list twice.");
  }
  const needsChoice = !isSaved && sameDay.length > 0 && !replaced && item.action !== "add";
  const canTick = errors.length === 0 && !isSaved && !needsChoice;
  return {
    errors, notes, reason, warnings, isSaved, replaced, canTick,
    sameDay: isSaved ? [] : sameDay,
    isClean: canTick && warnings.length === accepted, // ticked without asking
  };
}
