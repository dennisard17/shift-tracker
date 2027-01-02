// Rules for the home screen: the next shift and the seven columns of a week.
// Nothing here touches the page, so tests.html can test it on its own.

// The week view always shows at least these hours.
const FIRST_HOUR = 7;
const LAST_HOUR = 23;

const startOf = (shift) => new Date(`${shift.date}T${shift.rosteredStart}`);
const isRunning = (shift, now = new Date()) => startOf(shift) <= now && isPlanned(shift, now);

// All shifts that have not ended, the first one first.
function plannedShifts(shifts, now = new Date()) {
  return shifts.filter((shift) => isPlanned(shift, now)).sort((a, b) => startOf(a) - startOf(b));
}

// The big card shows the first planned shift, in any week. The list below it
// shows the other planned shifts of this week.
function homeShifts(shifts, now = new Date()) {
  const [next = null, ...rest] = plannedShifts(shifts, now);
  const monday = mondayOf(todayText(now));
  return { next, later: rest.filter((shift) => mondayOf(shift.date) <= monday) };
}

// Counts shifts per week, the first week first: [{ monday, count }]
function countByWeek(shifts) {
  const mondays = shifts.map(({ date }) => mondayOf(date)).sort();
  return [...new Set(mondays)].map((monday) => (
    { monday, count: mondays.filter((other) => other === monday).length }
  ));
}

// "today", "tomorrow" or "Wed 20 Jan"
function relativeDay(date, today) {
  if (date === today) return "today";
  if (date === addDays(today, 1)) return "tomorrow";
  return formatDay(date, { weekday: "short", day: "numeric", month: "short" }).replace(",", "");
}

// Start and end in hours on the day the shift starts. 18:00-00:30 is 18 to 24.5.
function hoursOf(shift) {
  const start = toMinutes(shift.rosteredStart) / 60;
  return { start, end: start + shiftLength(shift.rosteredStart, shift.rosteredEnd) / 60 };
}

// Places the shifts of one week. Returns { from, to, days }, all in hours.
// from and to are the same for all seven days, so the days can be compared.
// days: [{ date, blocks: [{ shift, start, end, lane, lanes }] }]
// Shifts at the same time get their own lane, side by side.
function weekView(monday, shifts) {
  const times = shifts.map(hoursOf);
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(monday, i);
    return { date, blocks: placeBlocks(shifts.filter((shift) => shift.date === date)) };
  });
  return {
    from: Math.min(FIRST_HOUR, ...times.map(({ start }) => Math.floor(start))),
    to: Math.max(LAST_HOUR, ...times.map(({ end }) => Math.ceil(end))),
    days,
  };
}

function placeBlocks(shifts) {
  const blocks = shifts.map((shift) => ({ shift, ...hoursOf(shift) }))
    .sort((a, b) => a.start - b.start || a.end - b.end);
  let group = []; // blocks that overlap, directly or through another block
  let groupEnd = 0;
  let laneEnds = []; // when each lane is free again
  const closeGroup = () => {
    for (const block of group) block.lanes = laneEnds.length;
    group = [];
    laneEnds = [];
  };
  for (const block of blocks) {
    if (block.start >= groupEnd) closeGroup();
    const free = laneEnds.findIndex((end) => end <= block.start);
    block.lane = free === -1 ? laneEnds.length : free;
    laneEnds[block.lane] = block.end;
    group.push(block);
    groupEnd = Math.max(groupEnd, block.end);
  }
  closeGroup();
  return blocks;
}
thisDoesNotExist();
