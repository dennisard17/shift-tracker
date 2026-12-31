// Rules for shifts at the same time, also past midnight.
// Nothing here touches the page, so tests.html can test it on its own.

// Start and end in minutes since one fixed day, so shifts on different days can
// be compared. Rostered times, breaks do not matter.
function minuteRange({ date, rosteredStart, rosteredEnd }) {
  const start = (Date.parse(`${date}T00:00Z`) / 60000) + toMinutes(rosteredStart);
  return { start, end: start + shiftLength(rosteredStart, rosteredEnd) };
}

// Shared minutes. 0 if one starts when the other ends.
function overlapMinutes(a, b) {
  const [one, two] = [minuteRange(a), minuteRange(b)];
  return Math.max(0, Math.min(one.end, two.end) - Math.max(one.start, two.start));
}

const samePlace = (a, b) => a.workplaceId === b.workplaceId;

// Every pair of shifts at the same time, in order of when the overlap starts:
// [{ first, second, minutes }]. second starts last, so the overlap starts on
// its date.
function findOverlaps(shifts) {
  const sorted = shifts.map((shift) => ({ shift, ...minuteRange(shift) })).sort((a, b) => a.start - b.start);
  const pairs = [];
  sorted.forEach((second, index) => {
    for (const first of sorted.slice(0, index)) {
      const minutes = Math.min(first.end, second.end) - second.start;
      if (minutes > 0) pairs.push({ first: first.shift, second: second.shift, minutes });
    }
  });
  return pairs;
}

// Shifts that overlap each other are one problem, also in a chain: A with B and B
// with C. Returns [{ date, shifts, minutes }], minutes is for two shifts.
function groupOverlaps(pairs) {
  let groups = [];
  for (const { first, second, minutes } of pairs) {
    const isTouching = ({ shifts }) => shifts.includes(first) || shifts.includes(second);
    const joined = groups.filter(isTouching);
    const shifts = [...new Set([...joined.flatMap((group) => group.shifts), first, second])]
      .sort((a, b) => minuteRange(a).start - minuteRange(b).start);
    const group = { date: joined[0]?.date ?? second.date, shifts, minutes };
    groups = [...groups.filter((other) => !isTouching(other)), group];
  }
  return groups.sort((a, b) => minuteRange(a.shifts[0]).start - minuteRange(b.shifts[0]).start);
}

const hasOverlap = (shifts) => findOverlaps(shifts).length > 0;

// Problems that have not ended. One of the shifts may still go on after it.
function openOverlaps(shifts, now = new Date()) {
  return groupOverlaps(findOverlaps(shifts.filter((shift) => isPlanned(shift, now))));
}

// The overlaps that a change adds or makes longer.
function newOverlaps(oldShifts, newShifts) {
  const key = ({ first, second }) => [first.id, second.id].sort().join(" ");
  const old = new Map(findOverlaps(oldShifts).map((pair) => [key(pair), pair.minutes]));
  return findOverlaps(newShifts).filter((pair) => pair.minutes > (old.get(key(pair)) ?? 0));
}

// The same workplace, date and times as another saved shift.
function findTwin(shift, shifts) {
  return shifts.find((other) => other.id !== shift.id && samePlace(other, shift) && sameTimes(other, shift));
}

// ---------- Text ----------

const weekdayOf = (date, weekday) => formatDay(date, { weekday });

const overlapDay = ({ date }) =>
  formatDay(date, { weekday: "short", day: "numeric", month: "short" }).replace(",", "");

// "Fri 22 Jan: Harbour Hotel and Corner Cafe overlap by 3 hours", or
// "Fri 22 Jan: 3 shifts overlap"
function overlapTitle(group, nameOf) {
  const { shifts, minutes } = group;
  if (shifts.length > 2) return `${overlapDay(group)}: ${shifts.length} shifts overlap`;
  const who = samePlace(...shifts) ? `two shifts at ${nameOf(shifts[0])}` : shifts.map(nameOf).join(" and ");
  return `${overlapDay(group)}: ${who} overlap by ${exactTime(minutes)}`;
}

// The same with the times of every shift: "Fri 22 Jan: Harbour Hotel 08:00-14:00
// and Corner Cafe 12:00-18:00, 2 hours".
function overlapLine(group, nameOf) {
  const texts = group.shifts.map((shift) => `${nameOf(shift)} ${timesWithDay(shift, group.date)}`);
  if (texts.length === 2) return `${overlapDay(group)}: ${texts.join(" and ")}, ${exactTime(group.minutes)}`;
  const last = texts.pop();
  return `${overlapDay(group)}: ${texts.length + 1} shifts overlap, ${texts.join(", ")} and ${last}`;
}

// "17:00-22:00", or "Sat 22:00-06:00" if it is not on this date.
function timesWithDay({ date, rosteredStart, rosteredEnd }, otherDate) {
  return `${date === otherDate ? "" : `${weekdayOf(date, "short")} `}${rosteredStart}-${rosteredEnd}`;
}

// For a day in the calendar: overlaps with a shift that starts on another day.
function overlapNotes(date, shifts) {
  return findOverlaps(shifts)
    .filter(({ first, second }) => first.date !== second.date && [first.date, second.date].includes(date))
    .map(({ first, second, minutes }) => {
      const other = first.date === date ? second : first;
      return `Overlaps with ${weekdayOf(other.date, "long")}'s shift by ${exactTime(minutes)}`;
    });
}
