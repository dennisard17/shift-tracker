// Rules for the month calendar: its days, totals and the notes below a day.
// Nothing here touches the page, so tests.html can test it on its own.

const byStart = (a, b) => startOf(a) - startOf(b);

// "2027-01" and -1 -> "2026-12"
function moveMonth(month, step) {
  const [year, number] = month.split("-").map(Number);
  return todayText(new Date(year, number - 1 + step, 1, 12)).slice(0, 7);
}

// All days of the weeks that touch the month, from Monday to Sunday. A shift is
// only on its start date: [{ date, isInMonth, shifts }]
function monthDays(month, shifts) {
  const days = [];
  let date = mondayOf(`${month}-01`);
  while (date.slice(0, 7) <= month || days.length % 7 > 0) {
    const day = date;
    days.push({
      date,
      isInMonth: date.slice(0, 7) === month,
      shifts: shifts.filter((shift) => shift.date === day).sort(byStart),
    });
    date = addDays(date, 1);
  }
  return days;
}

// The weeks of monthDays with their totals. The days of another month count too, so
// a week has the same total as on home and in List. dates is only there for a week
// in two months: [{ days, total, dates }]
function monthWeeks(month, shifts) {
  const days = monthDays(month, shifts);
  return Array.from({ length: days.length / 7 }, (_, i) => {
    const week = days.slice(i * 7, i * 7 + 7);
    const [first, last] = [week[0].date, week[6].date]
      .map((date) => formatDay(date, { day: "numeric", month: "short" }));
    return {
      days: week,
      total: addUp(week.flatMap((day) => day.shifts)),
      dates: week.every(({ isInMonth }) => isInMonth) ? "" : `${first} - ${last}`,
    };
  });
}

const shiftsInMonth = (month, shifts) => shifts.filter(({ date }) => date.slice(0, 7) === month);

// What to say about the shifts of one day, in order of their start.
function dayNote(shifts) {
  if (shifts.length === 0) return "No shifts";
  const gaps = [];
  let end = 0; // the latest end so far, because a long shift can hide a short one
  for (const [index, shift] of shifts.entries()) {
    const start = toMinutes(shift.rosteredStart);
    if (index > 0) gaps.push(start - end);
    end = Math.max(end, start + shiftLength(shift.rosteredStart, shift.rosteredEnd));
  }
  if (gaps.length === 0) return "";
  if (gaps.some((gap) => gap < 0)) return "These shifts overlap";
  if (gaps.every((gap) => gap === 0)) return "No gap between shifts";
  const texts = gaps.map(shortHours);
  const last = texts.pop();
  return `${texts.length > 0 ? `${texts.join(", ")} and ` : ""}${last} between shifts`;
}

// Shifts of the day before that end on this day, for example "Saturday's shift
// ends at 06:00". Ending at exactly 00:00 is not worth a note.
function notesFromDayBefore(date, shifts) {
  const before = addDays(date, -1);
  const name = formatDay(before, { weekday: "long" });
  return shifts
    .filter((shift) => shift.date === before && shift.rosteredEnd !== "00:00" &&
      endsNextDay(shift.rosteredStart, shift.rosteredEnd))
    .sort(byStart)
    .map(({ rosteredEnd }) => `${name}'s shift ends at ${rosteredEnd}`);
}
